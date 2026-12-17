# No Point system: a fixed 15-minute Fairness window, and a Winner without a Score

> **Supersedes [ADR-0004](0004-match-keeps-its-target.md).**

The app is now used for pickleball as well as badminton, and the two use different game formats: pickleball games go to 11 (sometimes 15 or 21), badminton to 21 or 31. So a Session no longer has a Point system, and a Match no longer has a Target. We considered keeping a per-Session format with more choices (11/15/21/31). We dropped it because the only thing the format did was reject Scores and size the Fairness window, and neither needs a choice.

- **Score**: any two different whole numbers of 0 or more. The Team with more points is the Winner. No points total is checked, so no Score from a real game is ever rejected.
- **Fairness window**: a fixed 15 minutes, which was the 21-point value. It now applies to Sessions that used to be on 31 points too, Active sessions included. A shorter window only leans Fairness more on fewest-overall and Wait, so it suits short pickleball games and does little harm to long badminton ones.
- **Winner**: when a Match ends, the Session host can pick the Team that won without entering a Score. A picked Winner counts exactly like a scored win in the Standings, Win rate, Play record and Top winners. An Ended match has a Winner, a Winner and a Score, or neither.

The Session's planned hours only fed the Point system suggestion, so they go too. A Point system, Target or planned hours stored in older Sessions and Ended sessions is ignored when read.
