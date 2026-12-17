# 01: Court levels

**What to build:** The Session host can give a Court **Court levels**: the Skill levels a Session player needs to be picked onto it, for example an Advanced-only Court. The Court card's pencil opens an "Edit court" sheet with the Court name and toggle chips for the Court levels. All three Skill levels are always offered, and the sheet warns when the selection fits fewer than 4 Session players. Every pick the app makes respects Court levels, restricted Courts get their Lineups first, and a Queue can't be moved onto a Court it doesn't fit.

See ADR-0011 and `.scratch/court-levels-and-fixed-partners/spec.md` (§1–6 and §12, Implementation notes).

**Blocked by:** none

**Status:** done

- [x] Domain: `Court.levels?: SkillLevel[]`, absent when unrestricted (when no level, or every Skill level, is selected). `parseSession` drops unknown levels.
- [x] `setCourtLevels(session, courtId, levels, ctx)` in `operations.ts`: refuses an empty set and re-picks the Court's Lineup if it no longer fits. An Active match keeps playing.
- [x] `setSkill` re-picks a Lineup on a restricted Court that the player no longer fits.
- [x] Engine: `candidatesFor` filters by the Court's levels, so Lineups, Rehash, replacing one player and Swap anyway all respect them. `rehashAll`'s local search treats a swap that breaks Court levels as illegal.
- [x] `fillLineups` gives restricted Courts their Lineups first (the one with the fewest players who fit first), then unrestricted Courts by number.
- [x] `upNext` forecasts for an unrestricted Court and returns null when every Court is restricted.
- [x] All three levels are offered. "Only 2 players fit this court." ("Only 1 player fits this court.", "No players fit this court.") when the selection fits fewer than 4 Session players who aren't removed (Sitting out counts; a player whose Fixed partner doesn't fit doesn't). Unit-tested.
- [x] "Edit court" sheet (replaces "Edit court name"): Court name field as before, plus a "Court levels" chip row. Toast "Court updated", or "Court renamed" when only the name changed.
- [x] A restricted Court's header shows a badge per level, for viewers too.
- [x] With fewer than four free players who fit: no Lineup, and the Court says "Waiting for Advanced players" (its levels joined with "or").
- [x] Queues: Move to court is disabled for a Court whose levels the Queue doesn't fit, with the reason "Ana isn't Advanced" (the first player in Queue order who doesn't fit).
- [x] Simulation: 4–6 Advanced players on an Advanced-only Court out of 3 Courts. Rests in a row stays within its limit and nobody is starved. The existing ADR-0009 sweep passes unchanged.
- [x] Shared clubs: run the `firestore-rules` checklist and confirm no Security Rules or Backend change is needed (the Session is JSON text to the rules).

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

`e2e/emulator/shared-sessions.spec.ts`:

- The Player watching sees the host's Court levels badge and has no Court levels chips.
