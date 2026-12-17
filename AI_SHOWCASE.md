# AI workflow story: building Draft Room with Junie

Draft Room is a Fearless draft scouting tool for League of Legends coaches. This page explains how the AI coding agent Junie (JetBrains) was used to build it, what worked, what had to be checked by hand, and how licensed match data was kept away from the agent the whole time.

Every Junie task below is recorded in [`docs/junie/`](docs/junie/) with the exact prompt, Junie's trimmed log, and the review that followed.

## The setup

- **PyCharm** as the project IDE.
- **Junie CLI** in non-interactive mode: `junie --task "<spec>" -p <project>`, with step limits per task. Running it from the command line meant every task was a written spec that could be saved word for word, which is how this page can show the real prompts.
- The first version of the data pipeline and the web app was written with a general AI coding assistant before the JetBrains tools were installed. From then on, new features and the test suites went to Junie, and every result was reviewed and checked against real data before it was committed.

## Rule zero: the agent never touches the licensed data

The GRID match data is licensed for this hackathon only and must never be committed or redistributed. Every Junie prompt opened with the same guardrail:

> Do NOT read, open or list data/ or ../stl-hackathon-2026-grid-starter (licensed data). You may read web/, tests/ and pipeline/ to learn the shape of model.json.

That forced a better design. Junie learned the data shape from the code that produces it (`pipeline/analytics.py`), and every test it wrote builds **synthetic games** instead of loading real ones. After each run, Junie's log was searched for any access to the data folders. There was none; Junie even reported it explicitly ("I did not access `data/`, the neighboring starter repository, or Git").

## Session 1: proving the win model cannot cheat

**Problem.** A draft win model is easy to fool yourself with. If a champion's strength is computed using the very games you then predict, accuracy looks great and means nothing. An earlier version of this project had exactly that bug.

**Task to Junie.** Write a pytest suite, on synthetic games only, that proves five things, the first being: *the features for a game are identical whether or not that game's own result, or any later game, exists.*

**What Junie did.** It read the source, ran a quick environment check, and wrote 8 tests. It went one step further than asked: besides testing the feature walker directly, it monkeypatched the `Walk` class and replayed the **whole model build** three times (target game won, target game lost, and with an extra later game), then asserted that the features recorded for the target game were identical each time. That end-to-end check is stronger than the unit test that was requested.

**Result.** 8 tests passing, no production refactor needed. ([log](docs/junie/01-tests.md))

## Session 2: the Series planner

**Problem.** In a best-of-five under Fearless rules, every champion played is locked for both teams for the rest of the series. Coaches need to know *when* each player runs out of comfortable champions, and what to ban in each game.

**Task to Junie.** A full new view with three cards (pool runway per player, what the opponent will have burned by Game 3, ban plan per game), with the rule that every number must show its sample size, and a plain-English explanation of the method at the top.

**What Junie did.** It built the view, wrote the method paragraph, and added 8 node tests for the pure functions using synthetic rosters.

**Human review, and a lesson.** In the browser, a player with 7 comfort champions showed "out by Game 7" while also showing 0.69 expected bans per game. It looked as if the bans were being ignored. On working it through, Junie was right: under Fearless, **bans reset every game and only picks are locked**, so a pool of 7 with fewer than one ban per game really does last into Game 7. The formula stayed.

The review did find what was missing: the view answered "what happens normally?" but not the question a coach actually asks, "what if we aim our bans at this player?". One line was added by hand: runway if 3 of the 5 bans target that player every game. That turned the view into a ban plan. On the last six months of data it flags one opposing top laner as out of comfort picks by Game 5 under targeted bans, which is a concrete, usable prep note. ([log](docs/junie/02-series-planner.md))

## Session 3: coach-ready output

**Task to Junie.** Two features: open the app on the last 180 days by default (with "All games" and "Last 6 months" buttons), and a one-page printable scouting report that reuses the Scout view's insight logic instead of duplicating it.

**What Junie did.** It refactored the insight generation so the screen and the report share one source, added print CSS, extended the tests to 13, and checked that a synthetic five-player report fits on one printed page. ([log](docs/junie/03-print-report.md))

## Session 4: the README

**Task to Junie.** Write the project README for a judge or coach arriving cold: what it is, how to run it, how the data stays private, where the evidence is.

**What Junie did.** A clear, well-structured README. The review caught two claims that were not quite true (build credits that left out who wrote the first version, and wording that implied screenshots were raw data). Both were corrected by hand before committing. ([log](docs/junie/04-readme.md))

## Session 5: a judge-ready demo without exposing licensed data

**The problem.** Judges need a working link, but the GRID data licence does not allow redistribution, and the app's model file is built from that data.

**Task to Junie.** Encrypt the model file (PBKDF2 key derivation, AES-GCM) with a small Python script, and teach the web app to fetch the encrypted file and decrypt it in the browser with Web Crypto when a password is entered, with a clear "Wrong password" message and tests on both sides.

**What Junie did.** The encryption script, the in-browser unlock screen, and tests in Python and JavaScript that round-trip a synthetic model. The hosted demo serves only the encrypted file; the password is given to judges in the testing instructions. The live file was downloaded and decrypted independently to confirm it was complete. ([log](docs/junie/05-encrypted-demo.md))

**A tooling lesson.** The Junie CLI on Windows failed with "Incorrect function" when run with no attached input. Piping empty input into it fixed this, and every later session ran unattended.

## Session 6: links a coach can send

**Task to Junie.** Put the whole screen state (view, teams, game, Fearless locks, the draft so far) in the page address, with a "Copy link" button on every view, so a coach can send the exact draft to the staff chat.

**What Junie did.** Pure encode and decode functions with 8 new tests (round trips, unknown teams, malformed links, champion names with spaces and apostrophes), plus the buttons and a clipboard fallback. Checked by opening a replayed Game 3 link in a fresh page: the full draft came back. ([log](docs/junie/06-share-links.md))

## What made the workflow work

1. **Write the spec like a ticket.** Purpose, exact behaviour, edge cases ("show 'not enough games' instead of crashing"), and how to verify. Junie's output tracked the quality of the spec closely.
2. **Guardrails in every prompt.** No licensed data, no git. The agent works on code; a person decides what gets committed.
3. **Tests are part of the task, not an afterthought.** Every session ended with Junie running the tests itself, and the tests were rerun independently before committing.
4. **Review in the real product.** All six sessions were checked in the browser on real data. One review led to a real improvement (targeted bans). Another showed that a suspected bug was not a bug, which is worth knowing before "fixing" correct code.
5. **Keep the evidence.** Prompts and logs live in the repository, with local paths stripped out.

## By the numbers

| | |
|---|---|
| Junie sessions | 6 |
| Tests written by Junie | 11 pytest + 27 node |
| Features delivered | Series planner, targeted-ban runway (human addition), recent-window default, printable report, README, encrypted demo, share links |
| Licensed data files read by the agent | 0 |
