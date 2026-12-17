# Draft Room

Draft Room helps pro and academy League of Legends coaches and analysts prepare for opponents. Fearless draft makes Games 3 to 5 unpredictable as champion pools shrink, while scouting often lives in spreadsheets.

## What it does

### Scout an opponent

![Scout view](docs/img/scout.png)

- Review an opponent's picks, bans, player champion pools and generated scouting insights, with game counts.
- Compare Game 1, Game 2 and Game 3 or later tendencies, or add another team for head-to-head context.
- Filter by date, with the last six months selected by default relative to the latest game in the data.

### Fearless draft board

![Board view](docs/img/board.png)

- Enter picks and bans in draft order and see suggestions based on team history and available champions.
- Mark champions already played in the series to remove them from both teams' options, or load a historical series with earlier picks filled in.
- See player pool availability and an estimated win chance, a secondary signal rather than a verdict.

### Series planner

![Planner view](docs/img/planner.png)

- Plan a best-of-three or best-of-five with estimated comfort pool runway for each team's players.
- See a forecast of the opponent's picks and suggested bans by game, with sample sizes and warnings where data is sparse.
- Compare normal runway with a scenario in which three bans per game target a player.

### How sure are we?

![Method view](docs/img/method.png)

- Compare the model's accuracy, log loss and Brier score against team strength and other baselines on later games.
- Review calibration and data quality notes, including the limits of draft-based win predictions.

### Print report

![Report view](docs/img/report.png)

- Print an opponent report using the Scout view's team and date window.
- Include scouting insights, picks, bans, player pools and a best-of-five ban plan with targeted runway.

## Run it locally

The match data is licensed for the hackathon only and is never stored in this repository. Clone the official data next to this project:

```
hackathon/
  stl-hackathon-2026-grid-starter/   official data (never committed)
  draft-room/                        this repository
```

Then, with Python 3.14 (zstd is built in) and numpy:

```
python pipeline/extract_drafts.py
python pipeline/analytics.py
python -m http.server 8899
```

Open http://127.0.0.1:8899/web/. Set `STL_DATA_DIR` if the data lives somewhere else.

## Password-protected demo

If the data licence permits hosting the demo, create the encrypted model with the already-installed `cryptography` package:

```
python pipeline/encrypt_model.py <input model.json> web/model.enc <password>
```

Publish only the web files, including `model.enc`, and never publish the plaintext model or source data. Serve the demo over HTTPS (or localhost for testing); Web Crypto requires a secure context. Share a strong password separately. The command-line password may be visible in shell history and process listings. Anyone who can unlock the demo can recover the decrypted data, so password protection does not replace licence restrictions.

## Tests

With pytest, numpy, cryptography and Node.js 22+ installed, run:

```
python -m pytest -q
node --test tests/*.js
```

The tests use synthetic data only.

## How it was built

Draft Room is developed in PyCharm, and the Junie coding agent built the test suites, the Series planner, the print report and this README. The first version of the pipeline and web app was written with a general AI coding assistant before the JetBrains tools were set up. See [AI_SHOWCASE.md](AI_SHOWCASE.md) and [docs/junie/](docs/junie/) for the workflow and task records, and [docs/METHODOLOGY.md](docs/METHODOLOGY.md) for the method and model accuracy. On unseen games, draft features did not measurably beat team strength alone.

## Data and licence

The source code is MIT licensed (see `LICENSE`). The match data is not part of this repository and is licensed separately by Cloud9 Esports, Inc. and GRID.

No match data and no data files derived from it are in the repository. The screenshots in `docs/img/` show aggregate statistics only. The pipeline generates local files from the separately licensed data.
