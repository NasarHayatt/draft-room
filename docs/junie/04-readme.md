# Junie session 4: judge-facing README

Run with the Junie CLI (non-interactive) in this project, 2026-12-17.

## Task given to Junie

> Rewrite README.md for hackathon judges. Read web/, pipeline/, tests/, docs/METHODOLOGY.md and AI_SHOWCASE.md first so every claim matches the code. Do NOT read, open or list data/ or ../stl-hackathon-2026-grid-starter (licensed data). Do not run git commands. Do not use em dashes or en dashes anywhere; use commas, colons or full stops.
> Structure:
> 1. Title and a two-sentence pitch: who it is for (pro and academy League of Legends coaches and analysts) and the problem (Fearless draft makes Games 3 to 5 unpredictable; scouting lives in spreadsheets).
> 2. "What it does": one short section per view (Scout an opponent, Fearless draft board, Series planner, How sure are we?, Print report), 2 to 4 bullets each, describing real behaviour only. Leave an image placeholder line under each heading in the form ![Scout view](docs/img/scout.png) using these file names: scout.png, board.png, planner.png, method.png, report.png.
> 3. "Run it locally": keep the existing data layout block and commands (Python 3.14 with numpy; python pipeline/extract_drafts.py; python pipeline/analytics.py; python -m http.server 8899; open http://127.0.0.1:8899/web/). Note STL_DATA_DIR.
> 4. "Tests": python -m pytest -q and node --test tests/*.js, and say the tests use synthetic data only.
> 5. "How it was built": PyCharm and the Junie coding agent, linking AI_SHOWCASE.md and docs/junie/, and docs/METHODOLOGY.md for the method and model accuracy. Keep the honest statement that draft features did not beat team strength on unseen games.
> 6. "Data and licence": keep the existing licence paragraph; state that no match data or anything derived from it is in the repository.
> Keep it under about 150 lines, plain and direct. Finish with a one-paragraph summary.

## Review afterwards

Two edits by hand: the build credits were made complete (an earlier general AI assistant wrote the first version), and the data statement was made exact once aggregate screenshots were added.

## Junie's log (trimmed)

```
Authenticated successfully
? Opened file
README.md
The README was opened for review; no changes were made.
? Opened file
docs\METHODOLOGY.md
The methodology document was opened for review.
? Opened file
AI_SHOWCASE.md
The AI showcase document was opened.
? web-behavior
Inspection limited to `web/`; no files changed or tests run.
**Shared:** The browser fetches `../data/model.json`. The global date filter defaults to 180 days before the latest game in the data, not today; All games clears it. Rosters are players appearing in the team’s last five filtered games. Team selectors in the views are independent. (`web/app.js:10-15,25-35,65,421-449`)
- **Scout an opponent:** Shows record, date coverage, ranked bans and picks, phase counts, G1/G2/G3+ tendencies, player pools and generated insights; Compare with adds head-to-head context. No games produces an empty-state message. Player depth counts champions with at least two games; “current roster” is inferred, not an actual roster feed. (`web/app.js:38-66,72-127`)
- **Fearless draft board:** Enter actions in model-defined order, search champions, undo or clear, and see contextual top-eight recommendations, pool availability and model win chance. Previously used champions must be marked manually with **Shift-click** on an unused pool tile; clicking a marked tile removes it. Used or already drafted champions are unavailable for both picks *and bans*. Clear draft leaves the used set intact. Selecting a replay loads the complete historical draft and earlier picks; changing game falls back to the first available replay game if the requested game is absent. (`web/app.js:155-177,196-269,450-457`; `web/index.html:35-56`)
Recommendations are heuristics, not a simulator: opponent threats use historical picks, wins and early priority; G3+ weighting applies only with at least five G3+ games. The probability uses fixed model weights, team Elo, champion form and roster comfort; its draft impact is described as small. Date filtering changes profiles and inferred roster, not the loaded model coefficients. (`web/app.js:131-152,158-193,207-220`)
- **Series planner:** For BO3 or BO5, estimates both teams’ player-pool runway, forecasts opponent burns and suggests up to three bans per game. Comfort requires two player games; runway subtracts average observed opposing bans, then assumes one comfort pick per game. The targeted scenario assumes three bans, and shared champions can count for multiple players. Forecasts greedily allocate opponent picks only—not our picks—and reuse the G3+ bucket for later games; suggestions exclude forecast burns, not actual board state. Sparse samples produce explicit insufficient-data messages. (`web/app.js:272-355`; `web/index.html:59-65`)
- **How sure are we?:** Displays loaded holdout accuracy, log loss, Brier scores, baseline comparisons and calibration, plus data-quality notes. The UI cautions that draft features did not measurably beat team strength alone and the chance is not a verdict. These are source-presented claims and model values, not independently verified here; the board separately hard-codes “336 later games.” (`web/app.js:207-209,383-404`)
- **Print report:** A Scout button generates a printable opponent report from the Scout selectors and global window, then invokes browser print; print CSS hides the rest of the app. It includes insights, top-eight picks/bans, bucket picks, roster pools, a **fixed BO5** ban plan and targeted runway—not the current board or selected planner length. Empty data is handled explicitly. (`web/index.html:25-32`; `web/app.js:359-380,447`; `web/style.css:75-96`)
No README drafting was performed.
? pipeline-tests
**Data flow and prerequisites**
- `pipeline\extract_drafts.py:10–15,36–60` requires Python 3.14+ (`compression.zstd`) and reads `lol\series.csv`, `meta\games.csv`, and series files from `STL_DATA_DIR`, defaulting to the sibling `stl-hackathon-2026-grid-starter`. It writes `data\drafts.csv`; the environment variable does **not** change the output directory.
- `pipeline\analytics.py:15–19,26–59,277–298` requires NumPy, the generated CSV, and `meta\rosters.csv` from the same source directory. It writes `data\model.json`. Only complete 20-sequence, two-team, single-winner games survive loading; profiles, model and exported series use only rows whose validity string is exactly `True`.
- From the project root, generation commands are `py -3.14 pipeline\extract_drafts.py` then `py -3.14 pipeline\analytics.py`. Analytics expects enough valid games to train: its 80% training split must exceed the 150-game warmup. After writing the JSON, it also searches for a team name containing `Cloud9` and can fail if absent.
**README caveats**
- `pipeline\analytics.py:37–50` infers blue from the first draft action, ignoring supplied side labels; it does not validate that this action is actually a ban. Comments cite 19 incomplete games and 240 flipped labels, but those dataset-specific counts were not verified.
- `pipeline\analytics.py:197–274` computes Elo, decayed champion form and player-comfort features before each game, trains on the first 80% after warmup, scores the final 20%, then refits weights on all post-warmup games. Test-period features update with earlier test results; sorting is by date, series ID and game number, not precise event timestamp. `blueWinRate` covers all modeled games, not just the test set. Do not claim a particular measured accuracy without inspecting actual output.
**Tests**
- Suggested root commands: `py -3.14 -m pytest tests\test_analytics.py tests\test_extract_drafts.py` and `node --test tests\test_series_planner.js`. Python tests need pytest and NumPy; importing the extraction module also requires `compression.zstd`.
- `tests\test_extract_drafts.py` mocks zstd file access and checks synthetic event parsing; it does not test real decompression or full extraction. `tests\test_analytics.py` uses synthetic games and in-memory CSVs to check leakage, Elo, form decay, side inference, and separable logistic classification—not real-data model performance or the entire pipeline.
- `tests\test_series_planner.js` reads `web/app.js` into a Node VM with synthetic games and mocked browser elements/loading. Assertions cover runway, forecast burns, sample thresholds, windowing, report rendering, and replay context; this is not a real-browser or real-data integration test.
No tests were run and no files were changed; inspection remained within `pipeline\` and `tests\`.
? Edited files
Updated README.md
The README was updated to describe Draft Room’s scouting, Fearless draft, planning, and reporting features, along with tests, methodology, and data licensing.
? Searched "[—–]" in README.md
No matches found
? Opened file
README.md
The README file was opened.
? TASK RESULT
Rewrote README.md for hackathon judges.
### Changes
- Described the five views, local setup, tests, methodology and licence.
- Preserved the model's limitations and added image placeholders.
### Verification
- Reviewed the README against the source and checked for prohibited dash characters.
- Tests not run because the change is documentation only.
# FILES
Updated README.md
```
