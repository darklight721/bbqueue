# 01: Court levels

**What to build:** The Session host can give a Court **Court levels**: the Skill levels a Session player needs to be picked onto it, for example an Advanced-only Court. The Court card's pencil opens an "Edit court" sheet with the Court name and toggle chips for the Court levels. A Skill level is offered only if at least 4 Session players have it. Every pick the app makes respects Court levels, restricted Courts get their Lineups first, and a Queue can't be moved onto a Court it doesn't fit.

See ADR-0011 and `.scratch/court-levels-and-fixed-partners/spec.md` (§1–6 and §12, Implementation notes).

**Blocked by:** none

**Status:** ready-for-agent

- [ ] Domain: `Court.levels?: SkillLevel[]`, absent when unrestricted (also when every level is selected). `parseSession` drops unknown levels.
- [ ] `setCourtLevels(session, courtId, levels, ctx)` in `operations.ts`: refuses an empty set and re-picks the Court's Lineup if it no longer fits. An Active match keeps playing.
- [ ] `setSkill` re-picks a Lineup on a restricted Court that the player no longer fits.
- [ ] Engine: `candidatesFor` filters by the Court's levels, so Lineups, Rehash, replacing one player and Swap anyway all respect them. `rehashAll`'s local search treats a swap that breaks Court levels as illegal.
- [ ] `fillLineups` gives restricted Courts their Lineups first (the one with the fewest players who fit first), then unrestricted Courts by number.
- [ ] `upNext` forecasts for an unrestricted Court and returns null when every Court is restricted.
- [ ] Offered levels: at least 4 Session players who aren't removed (Sitting out counts), plus any level already selected. Unit-tested.
- [ ] "Edit court" sheet (replaces "Edit court name"): Court name field as before, plus a "Court levels" chip row. Toast "Court updated", or "Court renamed" when only the name changed.
- [ ] A restricted Court's header shows a badge per level, for viewers too.
- [ ] With fewer than four free players who fit: no Lineup, and the Court says "Waiting for Advanced players" (its levels joined with "or").
- [ ] Queues: Move to court is disabled for a Court whose levels the Queue doesn't fit, with the reason "Ana isn't Advanced" (the first player in Queue order who doesn't fit).
- [ ] Simulation: 4–6 Advanced players on an Advanced-only Court out of 3 Courts. Rests in a row stays within its limit and nobody is starved. The existing ADR-0009 sweep passes unchanged.
- [ ] Shared clubs: run the `firestore-rules` checklist and confirm no Security Rules or Backend change is needed (the Session is JSON text to the rules).

## E2E workflows

`e2e/session-courts.spec.ts`, new describe "Court levels":

- The host opens Edit court from the pencil and selects Advanced. The header shows the "Advanced" badge, and the Court's Lineup holds only Advanced players. Both survive a reload.
- A Skill level that fewer than 4 Session players have isn't offered. Once it's selected, it stays shown after a player leaves and it drops to 3.
- With fewer than four free Advanced players, the Court has no Lineup and shows "Waiting for Advanced players".
- An Advanced-only Court gets its Lineup before an unrestricted Court with a lower number.
- Changing a player in the Advanced Court's Lineup to Intermediate re-picks that Lineup.

`e2e/session-queues.spec.ts`:

- Move to court is disabled for an Advanced-only Court when the Queue holds an Intermediate, and shows the reason.

`e2e/emulator/shared-sessions.spec.ts`:

- The Player watching sees the host's Court levels badge and has no Court levels chips.
