# Court levels and Fixed partners are hard queueing rules

Extends the hard rules of ADR-0009 (one Match is four Session players in two Teams of two; nobody is on two Courts at once). The soft-rule priority order is unchanged.

The Session host can give a Court **Court levels** (the Skill levels a Session player needs to be picked onto it) and can make two Session players **Fixed partners** (they only ever play together, as one Team). We made both hard rules, applied to every pick the app makes: a Lineup, Rehash, Rehash all, filling a spot someone left, Swap anyway and Up next. The soft rules (Rest, Rests in a row, Fairness, Team balance, Mixing) then run only among the players and splits the hard rules allow. Queues are hand-built, so they may split Fixed partners. They may not break Court levels.

**Replace** (the host putting a player of their choosing into a Lineup) is hand-built too, but it keeps both hard rules: a Session player who doesn't fit the Court's Court levels, or who has a Fixed partner, can't be put in or taken out by Replace. Unlike a Queue, a Lineup is repaired by the engine whenever someone sits out, leaves, changes Skill level or gets a Fixed partner, and that repair would quietly undo a Replace that split Fixed partners. Replace ignores the soft rules on purpose: the host is overriding the app.

## Decisions

- **Court levels are a set of allowed Skill levels**, not a minimum level. A set also covers a Beginner-only Court or an Intermediate and Advanced Court.
- **Court levels only limit who goes onto that Court.** A player who fits a restricted Court can still play on any other Court. Confining them would leave a small group with long Streaks and nobody new to mix with.
- **Restricted Courts get their Lineups first**, the one with the fewest players who fit first, so an unrestricted Court doesn't take everyone a restricted Court could use.
- **A restricted Court picks among the players who fit, even if that breaks Rest.** With exactly four free Advanced players on an Advanced-only Court, they go on again and again. The app already lets this happen when there are few Spare players, and an empty Court on a club night feels worse. With fewer than four free players who fit, the Court has no Lineup.
- **A Court allows exactly the levels the host selects, and none selected means unrestricted.** All three levels are always offered, so selecting Advanced and Intermediate keeps out Beginners even when only 2 Session players are Beginners. Selecting all three is the same as unrestricted. A Court keeps its Court levels when players leave or change Skill level; only the host changes them.
- **A selection that fits fewer than 4 Session players is allowed, with a warning.** Edit court says "Only 2 players fit this court." and the Court then waits for players who fit. The count leaves out a player whose Fixed partner doesn't fit, as picking does. The host may set up a Court before late arrivals are added, and blocking the save would make them come back to it.
- **Fixed partners are picked together or not at all.** When one is Sitting out or in an Active match, the other waits instead of playing without them.
- **Fixed partners are placed by whichever of the two is owed less.** They rest if either one needs Rest, and they are owed a place only when both are. Being Fixed partners costs those two some play, never anyone else. Rests in a row still forces them in eventually.

## Consequences

- Players who fit a restricted Court play more often than the rest, because they have an extra Court the others can't use. The host chose this by restricting the Court.
- Up next forecasts for a Court without Court levels, and isn't shown when every Court has them.
- A Lineup of two Fixed partners against two other Fixed partners has only one possible split, so Rehash has to bring in other players. The fallback of changing only the Teams doesn't apply.
- A Session player whose Fixed partner is Sitting out is left out of Up next and of the Spare players count.

## Considered options

- **A minimum level** ("Intermediate and up"): simpler, but it can't make a Beginner-only Court.
- **Offering a level only when 4 Session players have it**: stops a Court that can't be filled by one level, but levels are combined. With 6 Intermediate, 2 Advanced and 2 Beginner players, a host couldn't keep a Court for Intermediate and Advanced (8 players), because Advanced wasn't offered and selecting Intermediate alone kept the Advanced players out.
- **Selecting every offered level means unrestricted** (and an unrestricted Court opens with every offered level selected): saves a tap for "everyone", but the sheet then claimed the Court was limited to the levels shown while it also took the levels too small to be offered, and a host who selected Advanced and Intermediate to keep Beginners out silently got an unrestricted Court.
- **A restricted Court waits instead of breaking Rest**: protects Rest, but leaves a Court empty while people are waiting to play.
- **Placing Fixed partners by whichever is owed more**: brings them in sooner, but then one of them plays ahead of players who are owed more.
- **Fixed partners are Partners only when both are free, and otherwise either can play alone**: keeps both playing, but they aren't really fixed, and "throughout the session" asked for them to be.
