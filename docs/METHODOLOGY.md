# Draft Room: methodology

## The problem

Under Fearless draft rules, any champion picked in a series is locked for both teams for the rest of that series. A coach preparing a best-of-five has two questions that a spreadsheet of pick rates cannot answer:

1. **What does this opponent do every time?** Which bans they always spend, which champions they take in the first three picks, who carries the roster.
2. **What will they do in Games 3, 4 and 5,** when around 20 to 33 champions are already gone and each player is down to their second and third choices?

Draft Room answers both, shows the sample size behind every number, and is honest about how far a draft can predict a result.

## Data

- Source: the official GRID League of Legends data supplied for the hackathon. It is loaded locally and never stored in this repository.
- Coverage: 741 series and 1,718 games from 2025-01-15 to 2026-10-12. 1,680 games have a complete 20-step draft and a valid result; the rest are left out.
- Draft actions come from the `team-banned-character` and `team-picked-character` events. Each action's position in the draft comes from `draftActions[].sequenceNumber`, and the acting team from `drafter.id`.
- Players are matched to picks through the roster file (player and champion per team per game).

### Two data facts that change the analysis

- **Side labels.** In 240 games the side label is reversed: the team marked red drafts in the blue order. Draft Room takes each team's side from the draft itself (the team that bans first is blue), so first-pick statistics are correct.
- **Every series is Fearless.** No champion is picked twice in a series by either team in this data. Before a game starts, the average number of champions already locked is 0 in Game 1, 9.9 in Game 2, 19.8 in Game 3 and 32.5 in Games 4 and 5.

## Scouting (what repeats)

For any team and any date window, Draft Room counts:

- **Bans**, with how many came in the first ban phase (draft steps 1 to 6).
- **Picks**, with record and how many were among the team's first three picks (steps 7 to 12).
- **Bans against them**: what the rest of the league refuses to let them play.
- **Game-number buckets** (Game 1, Game 2, Game 3 and later), to show how the draft shifts as Fearless pools shrink.
- **Player pools** for the current roster (players seen in the team's last five games): games and wins per champion, and depth, meaning champions with two or more games.

The scouting page turns these into plain sentences, for example "Bans Pantheon in 20 of 92 games (22%), 19 of them in the first ban phase", always with the count and the base.

## Draft board (live suggestions)

The board follows the real 20-step pro draft order. At each step it shows:

- **Our ban:** the opponent's most valuable champions still open. The score combines pick share, smoothed win rate and first-phase priority, and from Game 3 onward it also weighs what they play late in a series.
- **Our pick:** our own pick history, the best roster player's games on the champion, the change in modelled win chance, and whether the pick also denies one of their top champions.
- **Their turn:** what they are most likely to ban or pick, from their history.

The "already played this series" list removes champions from both teams, as Fearless rules do, and the opponent's player pools are struck through as champions disappear. A coach can also replay any real series in the data, game by game, with the Fearless locks filled in automatically.

## Win model, and how sure we are

The win chance uses a logistic regression with three features, all computed **online in date order using only games played earlier**:

1. Team strength: the Elo difference (K = 24).
2. Champion form: each picked champion's recent win rate, decayed over time (decay 0.995 per game, prior of 8 games at 50%).
3. Player comfort: how many earlier games each player has on the champion they picked.

A synthetic test suite (in `tests/`) checks that a game's features are identical whether or not its own result, or any later game, is known.

Evaluation: trained on the 1,194 games before 2026-02-16, tested on the 336 games from 2026-02-16 to 2026-10-12.

| Model | Accuracy | Log loss | Brier |
|---|---|---|---|
| Team strength + draft features | 63.7% | 0.641 | 0.223 |
| Team strength only (fitted) | 65.5% | 0.645 | 0.225 |
| Raw Elo | 64.0% | 0.640 | 0.224 |
| Coin flip | 50.0% | 0.693 | 0.250 |

**What this means.** Who the teams are explains most of a pro result. On unseen games, the draft features did not measurably improve on team strength. That is a real finding, not a failure. It is why Draft Room is built around scouting evidence and Fearless pool pressure, and shows the win chance only as a secondary signal with its accuracy printed next to it.

Calibration on the test games is reasonable in the middle and a little overconfident at the extremes: games predicted at 73% on average were won 66% of the time.

## Limits

- Small samples: many team and champion counts are under ten games. Every number shows its count so a coach can judge it.
- Patches change champion strength. The date filter lets a coach restrict everything to recent games.
- The data has no lane or role field. Player pools are linked to players, not roles.

## Tools

The project is set up in PyCharm, and JetBrains' coding agent Junie did real parts of the work: the synthetic test suite and the Series planner view. Each Junie task and its result are recorded in `docs/junie/`. The first version of the pipeline and web app was written with a general AI coding assistant before the JetBrains tools were installed; every part was reviewed and tested by hand.
