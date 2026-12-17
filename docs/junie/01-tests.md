# Junie session 1: leak-proof tests for the pipeline

Run with the Junie CLI (non-interactive) in this project, 2026-12-17.

## Task given to Junie

> Add a pytest test suite in tests/ for pipeline/analytics.py and pipeline/extract_drafts.py.
> Rules: do NOT read, open or list anything in data/ or in ../stl-hackathon-2026-grid-starter (licensed data that must never be used in tests); build small synthetic games inside the tests instead. Do not run git commands and do not commit.
> Tests to write:
> 1. The Walk features for a game must be identical whether or not that game's own result and any later games exist (no look-ahead leakage).
> 2. Elo updates are zero-sum and the winner gains.
> 3. ChampForm decays toward its prior.
> 4. Draft side is taken from the team that bans first, even when the side label is reversed.
> 5. fit_logistic on separable synthetic data reaches accuracy above 0.9.
> Read the source first to learn the real function signatures and only test behaviour that exists; if something cannot be tested without refactoring, make the smallest refactor and explain it. Add pytest to a requirements-dev.txt. Run the tests with python -m pytest -q and make them pass. Finish with a short summary of what you changed.

## Junie's log (trimmed)

```
Authenticated successfully
? Searched "requirements*.txt" 
No matches found
? Searched "tests/**" 
No matches found
? Opened file
pipeline\analytics.py
The analytics script was opened.
? Opened file
README.md
The README was opened, but its contents are not summarized because the action was a file-opening tool.
? draft-explorer
**Finding:** The first-ban-side behavior is not implemented in `pipeline/extract_drafts.py`; the test seam is `analytics.load_games()` (signature: `load_games()`, no arguments).
- In `extract_drafts.py`, `drafts(series)` accepts a series mapping with `series_id` and `file`, reads character-event JSON, and returns `(series_id, games)` where each sequence maps to `(action type, drafter team ID, champion)`. `main()` writes each action’s `side` using `team1_side`/`team2_side` metadata selected by matching team ID (lines 18–33, 36–59). Thus the extracted CSV can carry reversed side labels.
- In `analytics.py`, `load_games()` sorts actions by `seq`, assigns `first = acts[0]["team_id"]`, then maps that team to `"blue"` and the other to `"red"` (lines 36–45). The adjacent comment explicitly notes side labels are flipped in some games.
**Synthetic test input:** Give `load_games()` a `drafts.csv` with one complete game: 20 rows at sequences 1–20; exactly two consistent team IDs/names; the first sequence is a ban by team `T-first`; one team has `won=1` and the other `won=0`; and CSV `side` labels deliberately say `T-first=red`, `T-other=blue`. Include the columns written by the extractor (`series_id, game_id, game_number, event, date, patch, valid, team_id, team, side, won, seq, type, champion`). Provide an empty/header-only `meta/rosters.csv` with its expected columns. Assert the returned game’s `side` maps `T-first` to `blue` and `T-other` to `red`; `load_games()` ignores the input `side` column and filters out incomplete drafts or games without exactly one winner.
**Obstacle / scope:** `load_games()` has no injection parameters and reads `OUT/drafts.csv` plus `DATA/meta/rosters.csv`, so a unit test needs temporary fixture files and patched module globals (or mocked file reads). No files were changed, no tests were run, and no `data/` or sibling-repository contents were accessed.
! Running: python -c 'import sys, numpy, pytest; print(sys.version); print("numpy", numpy.__version__); print("pytest", pytest.__version__)'
? Opened file
pipeline\analytics.py [133 - 253]
The analytics file was opened for inspection; no code changes or test results were reported.
? python -c 'import sys, numpy, pytest; print(sys.version); print("numpy", numpy.__version__); print("pytest", pytest.__version__)'
| 3.14.6 (tags/v3.14.6:c63aec6, Jun 10 2026, 10:26:10) [MSC v.1944 64 bit (AMD64)]
| <module 'numpy' from '~\\AppData\\Local\\Python\\pythoncore-3.14-64\\Lib\\site-packages\\numpy\\__init__.py'> 2.5.2
| <module 'pytest' from '~\\AppData\\Local\\Python\\pythoncore-3.14-64\\Lib\\site-packages\\pytest\\__init__.py'> 9.2.0
Python, NumPy, and pytest are available; the version check completed successfully.
? Opened file
pipeline\extract_drafts.py
The draft extraction script was opened for review.
? Edited files
Created requirements-dev.txt
Created pytest.ini
Created tests\test_analytics.py
Created tests\test_extract_drafts.py
Added development dependencies and pytest configuration, along with synthetic tests for analytics behavior and draft extraction. The files were created successfully.
! Running: python -m pytest -q
? python -m pytest -q
| .......                                                                  [100%]
| 7 passed in 0.31s
All seven tests passed successfully.
? Edited files
Updated tests\test_analytics.py
Added a regression test verifying that target-game features remain unchanged regardless of its result or the presence of a later game.
! Running: python -m pytest -q
? python -m pytest -q
| ........                                                                 [100%]
| 8 passed in 0.75s
The full test suite passed: all 8 tests succeeded, including the end-to-end replay check.
? TASK RESULT
Added a synthetic pytest suite for both pipeline modules.
### Changes
- Covered leakage, Elo, champion form, draft sides, logistic fitting, and event extraction without licensed data.
- Added development dependencies and restricted pytest collection to `tests/`; no production refactoring was needed.
### Verification
- `python -m pytest -q`: 8 passed.
# FILES
Created requirements-dev.txt
Created pytest.ini
Created tests\test_analytics.py
Created tests\test_extract_drafts.py
```
