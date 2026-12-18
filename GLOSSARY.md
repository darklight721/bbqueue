# Badminton Doubles Queueing

Organising doubles play at a club night: who plays on which court, with whom, and when — fairly, with balanced teams.

## People and groups

**Club**:
A named group of people who regularly play together. Holds the roster of Club players.
_Avoid_: Group, team, roster

**Club player**:
A person on a Club's roster, with a name and a Skill level. May be linked to an Account.
_Avoid_: Member, user

**Local club**:
A Club that exists only on one device, created while no Account was signed in there. Only that device can see it (on iPhone and iPad, only the browser or the installed app it was created in). It stays a Local club after an Account is created, until it is turned into a Shared club.
_Avoid_: Offline club, private club

**Shared club**:
A Club kept on the server and visible to every Account that has a Role in it. Every Club created while an Account is signed in, or that an Account is added to, is a Shared club.
_Avoid_: Online club, synced club, public club

## Accounts

**Account**:
A person's identity in the app, with a Name and an Account ID. Bound to where it was created: the device, and on iPhone and iPad also either the browser or the installed app — the two don't see each other's Accounts. Using the app without an Account is allowed and keeps everything on the device.
_Avoid_: User, profile, login

**Account ID**:
The short, readable, never-changing identifier given to an Account when it is created (derived from its Name). Shared with an Organizer so they can add the Account to a Club.
_Avoid_: Username, handle, user id, invite code

**Join link**:
A link to a Shared club that an Organizer shares so other people can Claim a Club player in it. A Club has one Join link at a time. An Organizer can reset it, which stops the old one working without affecting anyone already linked. A Local club has no Join link.
_Avoid_: Invite link, invite code, club link, share link

**Claim**:
An Account linking itself, through a Join link, to a Club player that isn't linked to any Account yet. It gives the Account the Player Role in that Club. Only an Organizer can link anyone else. The app may say "join" to the person doing it; that is UI copy only, not a separate term.
_Avoid_: Join, connect, self-link

**Role**:
What an Account may do in a Shared club: Organizer or Player.
_Avoid_: Permission, access level

**Organizer**:
A Role that may change the Club, its roster and Roles, start Sessions, run them, and delete its Ended sessions. A Shared club always has at least one Organizer; there is no separate owner.
_Avoid_: Owner, admin, manager

**Player**:
A Role that may view the Club, its Active session and its Ended sessions, and in an Active session may only make themselves Sitting out or leave. Not to be confused with Club player or Session player, which are about the roster and taking part, not about what an Account may do.
_Avoid_: Member, viewer, guest

**Session player**:
A person taking part in a Session. A snapshot of a Club player taken when they join the Session, or a Guest.
_Avoid_: Participant, attendee

**Guest**:
A Session player who was not on the Session's Club roster when the Session started (every Session player, when the Session has no Club). A Club player who joins after the Start is not a Guest.
_Avoid_: Extra player, additional player

**Skill level**:
A player's ability: Beginner (1), Intermediate (2), or Advanced (3). The number is the player's Skill value. A Session player's Skill level can be changed during the Session; that changes the Club player too only when the Session host chooses to.
_Avoid_: Rank, grade, rating

## Sessions

**Session**:
One evening of play, for one Club or for no Club (guests only), from Start to End. Keeps the Club's name as it was at Start. A Shared club has at most one Active session at a time; a device has at most one Active session that has no Club or is for a Local club.
_Avoid_: Event, game night

**Session host**:
The one Organizer, on one device, who runs an Active session of a Shared club. Only the Session host changes the Session; everyone else sees it live and can only ask for changes. Can be taken over by another Organizer.
_Avoid_: Runner, controller, master device

**Ended session**:
A Session that has been ended and kept, with its Session players and Ended matches, for looking back on. A Session ended without any Ended match is not kept. On a device, only the 50 most recently ended are kept; older ones are dropped. A Shared club keeps every Ended session, and the 50 most recently ended are shown. An Ended session can be deleted: one of a Shared club only by an Organizer, and then it is gone for everyone on the Club; any other by whoever holds the device. The app labels the list of Ended sessions "Past sessions"; that is UI copy only, not a separate term.
_Avoid_: Past session, archived session, old session

**Session summary**:
The recap of one Ended session: its totals and Top winners. Can be shared as an image.
_Avoid_: Recap, results, report

**Court**:
A playing area in a Session, known by its Court name. Either Idle or Busy (has an Active match).

**Court name**:
What a Court is called, so it matches the court at the venue. Starts as "Court 1", "Court 2" and so on, and the Session host can change it at any time during the Session. It lasts for that Session only, and two Courts in a Session can't share one. Matches already played on that Court show the new Court name too, until the Session has Ended.
_Avoid_: Court number, court label

**Court levels**:
The Skill levels a Session player needs to be picked onto a Court. Set by the Session host for that Session only; a Court that allows every Skill level is unrestricted. A Session player of another Skill level can still play on any other Court.
_Avoid_: Court restriction, court skill, advanced court

**Match**:
Four Session players split into two Teams of two, playing on a Court. Active until Ended or Removed.
_Avoid_: Game, rally

**Team**:
The two Session players on one side of a Match.
_Avoid_: Pair, side

**Partner**:
The other Session player on your Team.

**Fixed partners**:
Two Session players the Session host has set to play only together, always as one Team, for the rest of the Session. When one of them can't be picked, neither is. A Session player has at most one Fixed partner.
_Avoid_: Pair, partner lock, buddy

**Opponent**:
A Session player on the other Team in your Match.
_Avoid_: Rival, enemy

**Ended match**:
A Match that finished and counts toward history, Streaks and fairness. Has a Winner, a Winner and a Score, or neither.

**Removed match**:
A Match discarded as if it never happened. Leaves no trace in history or counts.
_Avoid_: Cancelled match

**Winner**:
The Team that won an Ended match: picked directly when the Match ends, or the Team with more points in its Score. Every win and loss counts from the Winner, whether or not there is a Score.
_Avoid_: Result, victor

**Score**:
The points each Team reached in an Ended match. Optional. The two Teams' points can't be equal, and the Team with more points is the Winner. No points total is required, so any game format fits.

**Standings**:
Every Session player who played at least one Ended match in a Session, in place order. Ranked by most wins, then fewest losses, then most Ended matches played. Players level on all three share a place. Only Ended matches with a Winner produce a win or a loss. Session players who never played are not in the Standings.
_Avoid_: Rankings, leaderboard, table

**Win rate**:
Wins divided by wins plus losses, over some set of Ended matches. Ended matches without a Winner count as played but not toward the Win rate. With no win or loss there is no Win rate.
_Avoid_: Win ratio, win percentage

**Play record**:
What one person has played across Ended sessions: their Ended matches, wins, losses, Win rate and Partners. Either a Club player's, within one Club, or an Account's own, across every Club player linked to it. Guests have no Play record. The app labels it "Stats"; that is UI copy only.
_Avoid_: Player stats, profile, career, history

**Last played**:
The day of the most recent Ended session in which a Club player played at least one Ended match, dated by that Session's Start. Being a Session player without playing a Match does not count, and neither does the Active session. A Club player who has never played has no Last played.
_Avoid_: Last seen, last active, last session

**Top winners**:
The Session players in 1st to 3rd place in a Session's Standings who have at least one win.
_Avoid_: Leaderboard, champions

## Queueing

**Lineup**:
The four Session players (already split into Teams) proposed by the app for an Idle Court, which the Session host can change one player at a time with Replace. Lineups on different Courts never share a player. A Lineup only holds Session players who fit its Court's Court levels, and keeps Fixed partners on one Team. A Lineup the host changed is still a Lineup: the app can change it again like any other.
_Avoid_: Suggestion, available players

**Replace**:
The Session host putting a Session player of their choosing into one spot of a Lineup, in place of the player there, who becomes free. The new player may be free, or come from another Court's Lineup, whose spot the app then fills by its usual rules (perhaps with the player just replaced, perhaps not, perhaps leaving that Court without a Lineup). An Opponent from this Lineup's other Team can be picked too; then the two trade places. Keeps the hard rules (Court levels, Fixed partners) and on purpose ignores Rest and Fairness. The Replace sheet labels its first group "Free players"; that is UI copy for free Session players, not Spare players.
_Avoid_: Edit, swap, substitute

**Rehash**:
Asking the app for a different Lineup for one Court, picked by the same rules as any Lineup. When no other players can come in without breaking Rest or Fairness, only the Teams change.
_Avoid_: Shuffle, reroll

**Rehash all**:
Asking the app to pick fresh Lineups for every Idle Court at once, spreading players across those Courts and Teams together.
_Avoid_: Global shuffle, reset lineups

**Queue**:
A hand-built pair of Teams (four Session players) waiting to be moved onto an Idle Court, overriding that Court's Lineup. A Queue does not hold its players: they can still appear in Lineups and other Queues.
_Avoid_: Manual match, waiting list

**Up next**:
The four Session players the app would put in a Lineup if a Court without Court levels freed up now (none is shown when every Court has Court levels), picked from the free Session players (not in an Active match, not Sitting out, not in a Lineup); all of them when fewer than four are free. Players coming off court can still change who is picked, so Up next is a forecast, not a promise.
_Avoid_: Waiting list, wait order, next lineup, bench

**Sitting out**:
A Session player temporarily not available to be picked for Lineups, while staying in the Session.
_Avoid_: Paused, inactive, benched

**Streak**:
The number of Matches a Session player has played back-to-back without a Rest.

**Rest**:
A Match starting without a Session player while that player was free to play and not in another Court's Lineup. Resets their Streak to zero. A Rest has no length: it is about who was picked (turn-taking), not how long the player was off court.

**Rests in a row**:
The number of Rests a Session player has had back-to-back since they last played. Resets to zero when they play or are Sitting out.
_Avoid_: Wait count, bench time

**Spare players**:
How many Session players there are beyond four per Court, not counting those Sitting out or whose Fixed partner is Sitting out. With 2 or fewer Spare players, the same players keep playing together or play long Streaks, whatever the app picks.
_Avoid_: Bench, extras, leftovers, free players

**Fairness window**:
The recent stretch of time used to judge who has played least: the last 15 minutes.

**Wait**:
How long a Session player has been free since their last Ended match (or since joining, if they have not played yet).

**Mixing**:
Preferring Lineups whose four Session players have shared the fewest Matches with each other, as Partners or Opponents, over the whole Session. Keeps the same groups of four from forming again and again.
_Avoid_: Shuffling, variety

**Team balance**:
The difference between the two Teams' total Skill values. Balanced means a difference of at most 1.
