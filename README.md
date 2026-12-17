# Draft Room

Fearless draft scouting for League of Legends coaches. Built for the Cloud9 x JetBrains Sky's The Limit Hackathon 2026, Category 2 (Macro Scouting and Draft Management).

Draft Room answers two coaching questions with evidence attached to every number:

1. **What pick and ban habits repeat most often for this opponent?**
2. **How does their draft change in Game 3, 4 or 5 of a Fearless series, when every champion already played is locked for both teams?**

## Run it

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

## What is inside

- `pipeline/extract_drafts.py` reads all 745 League of Legends series and writes one row per draft action.
- `pipeline/analytics.py` builds team profiles, the Fearless pool numbers and a draft win model that is tested on later games it never saw.
- `web/` is a static app: opponent scouting, a Fearless draft board with live suggestions, and a page that shows how accurate the model is.

Everything in `data/` is derived from the licensed match data and is git-ignored.

## Licence

The source code is MIT licensed (see `LICENSE`). The match data is not part of this repository and is licensed separately by Cloud9 Esports, Inc. and GRID.
