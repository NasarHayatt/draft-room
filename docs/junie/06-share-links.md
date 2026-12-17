# Junie session 6: shareable links

Run with the Junie CLI (non-interactive) in this project, 2026-12-17.

## Task given to Junie

> Add shareable links so a coach can send the exact screen to their staff. Do NOT read, open or list data/ or ../stl-hackathon-2026-grid-starter (licensed data). You may read web/, tests/ and pipeline/ to learn the shape of model.json. Do not run git commands. No new libraries.
> 
> 1. web/app.js: encode the current view state in location.hash, e.g. #view=board&us=<teamId>&them=<teamId>&side=blue&game=3&since=2026-04-15&used=<champ ids, comma separated>&draft=<20 slots, comma separated, empty for unfilled>. For scout: view, team, us, since. For planner: view, us, them, length, since. Write the hash with history.replaceState whenever the state changes (no new history entries per click). On load (after the model is ready, including after the password unlock), read the hash and restore that state; unknown or invalid ids must be ignored quietly and fall back to defaults, never crash.
> 2. Add a "Copy link" button next to "Print report" on Scout, next to "Clear draft" on the board, and in the planner pickers row. It copies location.href with navigator.clipboard.writeText and shows a short "Link copied" note for 2 seconds; if the clipboard API is unavailable, select the URL in a small read-only input instead.
> 3. Put the encode/decode logic in pure functions (stateToHash(state), hashToState(hash, model)) and export them the same way the existing testable functions are exported for node tests. Add node tests in tests/test_share_links.js: round trip for each view, invalid team id ignored, malformed hash ignored, champion names with spaces or apostrophes survive (use ids or encodeURIComponent).
> 4. Keep the existing style and wording rules: plain English, no long dashes.
> Run node --test tests/test_series_planner.js tests/test_model_encryption.js tests/test_share_links.js, python -m pytest -q, and node --check web/app.js. Finish with a short summary of what changed.

## Review afterwards

Checked in the browser on real data: a replayed Game 3 on the draft board produced a link; opening that link in a fresh page rebuilt the full 20-step draft and the Fearless locks. A link with an unknown team, a bad date and a series length of 7 fell back to defaults with no console errors. Known limit: editing the hash by hand on an already-open page does not re-apply it; opening the link (the normal case) does.

## Junie's log (trimmed)

```
Updated tests\test_series_planner.js
The test setup now mocks window location and history alongside the print function.
? Edited files
Updated tests\test_share_links.js
Added tests for restoring shared-link state, delaying restoration until model loading completes, and verifying clipboard confirmation and fallback behavior.
! Running: node '--check' 'web/app.js'
! Running: node '--test' 'tests/test_series_planner.js' 'tests/test_model_encryption.js' 'tests/test_share_links.js'
! Running: python '-m' 'pytest' '-q'
? node '--check' 'web/app.js'
The JavaScript syntax check completed successfully with no output.
? node '--test' 'tests/test_series_planner.js' 'tests/test_model_encryption.js' 'tests/test_share_links.js'
| ? decrypts the Python CLI output and rejects a wrong password and tampering (1259.1304ms)
| ...
| ? todo 0
| ? duration_ms 2564.5785
All three specified test suites completed successfully with exit code 0.
? python '-m' 'pytest' '-q'
| ...........                                                              [100%]
| 11 passed in 3.39s
All 11 tests passed.
? Found "champForm|winModel|champion|series.*games|teams.*name" in pipeline\analytics.py
pipeline\analytics.py [49—53]
pipeline\analytics.py [50—54]
pipeline\analytics.py [173—177]
pipeline\analytics.py [174—178]
pipeline\analytics.py [200—204]
...
8 files more
? Edited files
Updated web\app.js
Updated tests\test_share_links.js
Shared drafts now recognize champions found in replayed game actions, including bans. A regression test was added for champions that appear only in replayed bans.
! Running: python '-m' 'pytest' '-q'
! Running: node '--test' 'tests/test_series_planner.js' 'tests/test_model_encryption.js' 'tests/test_share_links.js'
! Running: node '--check' 'web/app.js'
? node '--check' 'web/app.js'
The JavaScript syntax check completed successfully.
? node '--test' 'tests/test_series_planner.js' 'tests/test_model_encryption.js' 'tests/test_share_links.js'
| ? decrypts the Python CLI output and rejects a wrong password and tampering (924.7523ms)
| ...
| ? todo 0
| ? duration_ms 1835.0373
All selected tests completed successfully with exit code 0.
? python '-m' 'pytest' '-q'
| ...........                                                              [100%]
| 11 passed in 2.50s
All 11 tests passed.
? TASK RESULT
Added shareable links for Scout, the draft board, and the series planner.
### Changes
- Restore and update view state through the URL hash.
- Added Copy link controls with clipboard fallback.
### Verification
- 27 Node tests and 11 Python tests passed; JavaScript syntax check passed.
# FILES
Updated web\index.html
Updated web\style.css
Created tests\test_share_links.js
Updated web\app.js
Updated tests\test_series_planner.js
```
