# Court levels and Fixed partners are hard queueing rules

Extends the hard rules of ADR-0009 (one Match is four Session players in two Teams of two; nobody is on two Courts at once). The soft-rule priority order is unchanged.

The Session host can give a Court **Court levels** (the Skill levels a Session player needs to be picked onto it) and can make two Session players **Fixed partners** (they only ever play together, as one Team). We made both hard rules, applied to every pick the app makes: a Lineup, Rehash, Rehash all, replacing one player, Swap anyway and Up next. The soft rules (Rest, Rests in a row, Fairness, Team balance, Mixing) then run only among the players and splits the hard rules allow. Queues are hand-built, so they may split Fixed partners. They may not break Court levels.

## Decisions

- **Court levels are a set of allowed Skill levels**, not a minimum level. A set also covers a Beginner-only Court or an Intermediate and Advanced Court.
- **Court levels only limit who goes onto that Court.** A player who fits a restricted Court can still play on any other Court. Confining them would leave a small group with long Streaks and nobody new to mix with.
- **Restricted Courts get their Lineups first**, the one with the fewest players who fit first, so an unrestricted Court doesn't take everyone a restricted Court could use.
- **A restricted Court picks among the players who fit, even if that breaks Rest.** With exactly four free Advanced players on an Advanced-only Court, they go on again and again. The app already lets this happen when there are few Spare players, and an empty Court on a club night feels worse. With fewer than four free players who fit, the Court has no Lineup.
- **Court levels are a choice only between at least two offered levels** (a level is offered when 4 Session players have it, or the Court already has it). When players leave or change Skill level so that a Court with Court levels has only its own level to choose from, it becomes unrestricted by itself: the host could no longer pick anything else for it, so it plays as an ordinary Court.
- **Fixed partners are picked together or not at all.** When one is Sitting out or in an Active match, the other waits instead of playing without them.
- **Fixed partners are placed by whichever of the two is owed less.** They rest if either one needs Rest, and they are owed a place only when both are. Being Fixed partners costs those two some play, never anyone else. Rests in a row still forces them in eventually.

## Consequences

- Players who fit a restricted Court play more often than the rest, because they have an extra Court the others can't use. The host chose this by restricting the Court.
- Up next forecasts for a Court without Court levels, and isn't shown when every Court has them.
- A Lineup of two Fixed partners against two other Fixed partners has only one possible split, so Rehash has to bring in other players. The fallback of changing only the Teams doesn't apply.
- A Session player whose Fixed partner is Sitting out is left out of Up next and of the Spare players count.

## Considered options

- **A minimum level** ("Intermediate and up"): simpler, but it can't make a Beginner-only Court.
- **A restricted Court waits instead of breaking Rest**: protects Rest, but leaves a Court empty while people are waiting to play.
- **Placing Fixed partners by whichever is owed more**: brings them in sooner, but then one of them plays ahead of players who are owed more.
- **Fixed partners are Partners only when both are free, and otherwise either can play alone**: keeps both playing, but they aren't really fixed, and "throughout the session" asked for them to be.
