# Junie session 2: Series planner view

Run with the Junie CLI (non-interactive) in this project, 2026-12-17.

## Task given to Junie

> Add a fourth view, "Series planner", to the static web app in web/ (index.html, app.js, style.css). Plain JavaScript, no libraries, no build step, keep the existing look and helper functions (profile, rankBy, topCount, esc, pct, teamName, gamesOf, the S.since date window).
> Rules: do NOT read, open or list data/ or ../stl-hackathon-2026-grid-starter; that data is licensed. You may read web/ and pipeline/ to learn the shape of model.json (see pipeline/analytics.py main()). Do not run git commands.
> 
> Purpose: in Fearless draft every champion picked in a series is locked for both teams in later games, so a coach preparing a best-of-3 or best-of-5 must know when each player runs out of comfortable champions and when to ban what.
> 
> The view needs pickers for Us, Opponent (default Cloud9 Kia and its most recent opponent, like the board) and Best of 3 or 5. Then three cards:
> 1. "Pool runway" for each team's current roster (players seen in the team's last 5 games, as profile() does): for each player, the number of comfort champions (2+ games in the window) and the game of the series where that player is expected to be out of comfort picks if they play one comfort champion per game while the opponent also bans their most-played ones. Use a simple, explained rule: comfort champions minus expected bans against that player per game (estimate from how often opponents ban that player's champions in the data, at least 0). Flag players whose runway is shorter than the series length.
> 2. "What they will have burned": using the opponent's G1 and G2 pick buckets, list per opponent player the champions most likely gone by Game 3, with the share of their G1/G2 games in which each was used.
> 3. "Ban plan by game": for Games 1..N, list 3 suggested target bans for that game number: champions with high pick share in the matching bucket (G1, G2, G3+), excluding ones that the forecast says are likely already burned; give the reason and sample size for each.
> Every number must show its sample size. Write the reasoning in plain English in a short paragraph at the top of the view. Handle teams with few games without crashing (show "not enough games").
> Check syntax with node --check web/app.js. Finish with a short summary of what you built and any assumptions.

## Review afterwards

Checked in the browser against the real data. Junie's runway formula was correct under Fearless rules (bans reset each game; only picks lock). One addition by hand: a second runway line for the coach's question "what if we aim 3 bans per game at this player?", which is what turns the view into a ban plan.

## Junie's log (trimmed)

```
? Opened file
web\style.css
The stylesheet was opened for review.
? Opened file
web\index.html
The HTML page was opened for inspection.
? Opened file
web\app.js [1 - 111]
The app.js file was opened, but its contents were not summarized.
? Opened file
web\app.js [100 - 220]
The application file was opened for inspection.
? Opened file
web\app.js [210 - 318]
The application file was opened for inspection.
? model-shape
Inspected only `pipeline/analytics.py` and `pipeline/extract_drafts.py`; no data directories or Git were accessed.
`main()` writes a `model.json` object with these top-level fields:
- `generated`: maximum `date` string across loaded complete games, including games not marked valid.
- `counts`: `games`, `validGames`, `series` (series count is across loaded games, not just valid ones).
- `order`: list of draft-order tokens.
...
- `bans[]`: `champ`, `count`, `rate`, `phase1`; `bannedAgainst[]`: `champ`, `count`, `rate`; `picks[]`: `champ`, `count`, `rate`, `wins`, `phase1`.
- `byGame` keys are `G1`, `G2`, or `G3+`; each value has `games`, `picks[]` and `bans[]` (each item: `champ`, `count`).
- `players[]`: `name`, `games`, `distinct`, `pool[]` (`champ`, `count`, `wins`).
- `fearless`: keyed by present game bucket (`G1`, `G2`, `G3`, `G4-5`); values have `games`, `avgChampsAlreadyUsed`.
- `winModel`: `weights`, `features`, `evaluation`, `champForm`, `champGames`, `elo`, `comfort`.
- `series[]`: each entry has `id` and `games[]`. Each game has `n`, `date`, `patch`, `teams`, `side`, `won`, `actions`.
- Game `teams` and `won` are objects keyed by team ID; `side` maps team ID to `blue`/`red`.
- `actions[]` has `seq`, `team`, `type`, `champ`, `player`. Picks can have a roster-resolved player name; bans have `player: null`.
Relevant caveats: the game records inside `series[].games` do **not** include a game ID or a `series` field; game number is `n`. Picks and bans are not separate game-level arrays—they are distinguished in `actions[].type` (`pick`/`ban`). `date` is derived from `scheduled_start[:10]` in the extractor. The `series` output, team profiles, fearless stats, and win model use only `valid` games; validity is not emitted on those game objects. A game is admitted to `load_games()` only with all 20 draft sequence numbers, exactly two teams, and a single winner. `side` is inferred from draft order, and the source explicitly warns that this label is flipped in 240 games.
These are pipeline schema facts only; per the mandatory join, confirm with the parent inspecting `web/` before treating any frontend interpretation or implementation assumption as final.
! Running: node '--version'
? Found "*" in tests
tests\test_analytics.py
tests\test_extract_drafts.py
? Opened file
README.md
The README was opened.
? node '--version'
| v24.18.0
Node.js version 24.18.0 is installed.
? Edited files
Created tests\test_series_planner.js
Added tests covering planner runway calculations, forecast pick selection and locking, and empty-sample behavior. The test file was created successfully.
! Running: node '--test' 'tests\test_series_planner.js'
? node '--test' 'tests\test_series_planner.js'
| ? runway uses player appearances, comfort bans and the date window (1.2957ms)
| ...
| at Test.run (node:internal/test_runner/test:1390:12)
| at async Test.processPendingSubtests (node:internal/test_runner/test:911:7)
? Edited files
Updated web\index.html
Updated web\app.js
Updated web\style.css
A Series Planner view was added, with controls for selecting teams and series length. It displays estimated player pool runway, opponent picks projected to be burned, and suggested bans by game.
! Running: node '--test' 'tests\test_series_planner.js'
! Running: node '--check' 'web\app.js'
? node '--test' 'tests\test_series_planner.js'
| ? runway uses player appearances, comfort bans and the date window (2.0431ms)
| ...
| ? todo 0
| ? duration_ms 147.1069
All three series planner tests passed with no failures.
? node '--check' 'web\app.js'
The JavaScript syntax check completed successfully.
? Edited files
Updated web\app.js
Updated tests\test_series_planner.js
The planner now requires at least two games for forecasts and ban suggestions, and displays insufficient-sample messages for smaller samples. Tests were added for these cases and rendered output behavior; the files were updated.
! Running: node '--check' 'web\app.js'
! Running: node '--test' 'tests\test_series_planner.js'
? node '--test' 'tests\test_series_planner.js'
| ? runway uses player appearances, comfort bans and the date window (1.5552ms)
| ...
| ? todo 0
| ? duration_ms 124.5115
All five series planner tests passed with no failures.
? node '--check' 'web\app.js'
The JavaScript syntax check completed successfully.
? Edited files
Updated web\app.js
Updated tests\test_series_planner.js
Updated the planner’s insufficient-data labels and clarification text, and adjusted the corresponding test expectations.
? Edited files
Updated tests\test_series_planner.js
Added a test verifying the planner uses board defaults and updates when the series length or date filter changes.
! Running: node '--check' 'web\app.js'
! Running: node '--test' 'tests\test_series_planner.js'
? node '--test' 'tests\test_series_planner.js'
| ? runway uses player appearances, comfort bans and the date window (1.7499ms)
| ...
| ? todo 0
| ? duration_ms 131.2913
All six series planner tests passed.
? node '--check' 'web\app.js'
The JavaScript syntax check completed successfully.
? Edited files
Updated tests\test_series_planner.js
Two tests were added for limiting included players to the last five team games and selecting the three highest-share picks when enough are available. The test file was updated.
! Running: node '--test' 'tests\test_series_planner.js'
? node '--test' 'tests\test_series_planner.js'
| ? runway uses player appearances, comfort bans and the date window (1.4589ms)
| ...
| ? todo 0
| ? duration_ms 118.8063
All 8 series planner tests passed with no failures.
? TASK RESULT
Added the Series planner for best-of-three and best-of-five preparation.
### Changes
- Added roster runway, projected burns, and game-by-game ban suggestions with sample sizes.
- Forecasts assume game-specific bans and project opponent picks only; later games reuse the G3+ bucket.
### Verification
- `node --check web/app.js` passed.
- Eight synthetic-data tests passed; licensed data was not accessed.
# FILES
Created tests\test_series_planner.js
Updated web\index.html
Updated web\app.js
Updated web\style.css
```
