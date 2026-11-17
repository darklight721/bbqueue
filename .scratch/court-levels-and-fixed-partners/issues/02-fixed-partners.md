# 02: Fixed partners

**What to build:** From a player's sheet, the Session host can pick another Session player as their **Fixed partner**. The two then only ever play together, always as one Team, for the rest of the Session. It works both ways, and each player has at most one. When one of them can't be picked (Sitting out, in an Active match, held by another Lineup), neither is, and the other shows "Waiting for Ana". For Rest and Fairness they are placed by whichever of the two is owed less. Queues can still split them.

See ADR-0011 and `.scratch/court-levels-and-fixed-partners/spec.md` (§7–11 and §13, Implementation notes).

**Blocked by:** 01 (Court levels). Both change the candidate stage in `select.ts`, and the rule that Fixed partners must both fit a restricted Court's levels needs Court levels to exist.

**Status:** ready-for-agent

- [ ] Domain: `SessionPlayer.fixedPartnerId?: string`, set on both players. `parseSession` drops a link that doesn't point back at the same player, or points at a removed player.
- [ ] `setFixedPartner(session, playerId, partnerId | null, ctx)` in `operations.ts`: sets both sides, ends any earlier Fixed partners of either player, and re-picks every Lineup that holds only one of the two. Active matches and Queues are left alone.
- [ ] `removePlayer` clears the other player's `fixedPartnerId`.
- [ ] Engine candidates: drop anyone whose Fixed partner isn't also a candidate for that Court. On a restricted Court, both have to fit the Court levels.
- [ ] Engine splits: Fixed partners always fill one Team. Team balance and Mixing only choose their opponents. Their own repeated partnership doesn't count against New partners.
- [ ] Engine ranking: `restKey`, `restsTier`, `owes`, the Fairness terms and Wait use the worse value of the two (ADR-0011). Unit-tested with partners whose counts differ.
- [ ] Rehash, Rehash all and Up next keep Fixed partners together. A Lineup of two sets of Fixed partners can only change by bringing in someone else; otherwise Rehash reports that there's no different Lineup.
- [ ] Swap anyway: bringing in a player who has a Fixed partner brings in both, in place of one whole Team.
- [ ] Spare players (`spare.ts`) leaves out a player whose Fixed partner is Sitting out. The Rests-in-a-row limit in `makeEnv` still counts them.
- [ ] `playerStatus`: "Waiting for <name>" while their Fixed partner is Sitting out.
- [ ] Player sheet (`PlayerMenuSheet`): a "Fixed partner" picker listing the other Session players who aren't removed, plus "None". Picking someone who already has a Fixed partner shows "Ends Ben's Fixed partners with Cara" before saving.
- [ ] Player list rows show "with Ana", for viewers too.
- [ ] Simulation: two sets of Fixed partners among 12 players on 2 Courts. Rests in a row stays within its limit and nobody is starved. The existing ADR-0009 sweep passes unchanged.
- [ ] Shared clubs: run the `firestore-rules` checklist and confirm no Security Rules or Backend change is needed. Sit-out requests (ADR-0007) only ever change the requester.

## E2E workflows

`e2e/session-players.spec.ts`, new describe "Fixed partners":

- The host sets Ana's Fixed partner to Ben from her player sheet. Both rows show "with …", and they appear together as one Team in a Lineup. This survives a reload.
- Ana sits out. Ben's status reads "Waiting for Ana" and he isn't in any Lineup or Up next. Ana comes back in and both can be picked again.
- Picking Cara for Ben shows the "Ends Ben's Fixed partners with Ana" note, and after saving Ana has no Fixed partner.

`e2e/emulator/shared-sessions.spec.ts`:

- The Player watching sees the "with …" on Fixed partners and has no Fixed partner picker.
