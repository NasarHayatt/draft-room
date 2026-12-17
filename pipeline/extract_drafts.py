"""Read every League of Legends series and write one row per draft action.

Output goes to data/ which is git-ignored: the match data licence forbids committing it.
"""
import csv
import json
import os
import pathlib
import sys
from concurrent.futures import ProcessPoolExecutor
from compression import zstd

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = pathlib.Path(os.environ.get("STL_DATA_DIR", ROOT.parent / "stl-hackathon-2026-grid-starter"))
OUT = ROOT / "data"


def drafts(series):
    """Return {game_id: {sequence: (type, team_id, champion)}} from live events."""
    games = {}
    with zstd.open(DATA / series["file"], "rt", encoding="utf-8") as f:
        for line in f:
            if "-character" not in line:
                continue
            for event in json.loads(line)["events"]:
                if event["type"] not in ("team-banned-character", "team-picked-character"):
                    continue
                name = event["target"]["state"]["name"]
                for game in (event.get("seriesStateDelta") or {}).get("games", []):
                    for a in game.get("draftActions", []):
                        seq = int(a["sequenceNumber"])
                        games.setdefault(game["id"], {})[seq] = (a["type"], a["drafter"]["id"], name)
    return series["series_id"], games


def main():
    with open(DATA / "lol/series.csv", encoding="utf-8") as f:
        series = list(csv.DictReader(f))
    with open(DATA / "meta/games.csv", encoding="utf-8") as f:
        meta = {g["game_id"]: g for g in csv.DictReader(f) if g["title"] == "lol"}
    OUT.mkdir(exist_ok=True)
    events = {s["series_id"]: s for s in series}
    stats = {"series": 0, "games": 0, "complete": 0, "incomplete": 0, "no_meta": 0}
    with ProcessPoolExecutor() as pool, open(OUT / "drafts.csv", "w", newline="", encoding="utf-8") as out:
        w = csv.writer(out)
        w.writerow("series_id game_id game_number event date patch valid team_id team side won seq type champion".split())
        for sid, games in pool.map(drafts, series, chunksize=8):
            stats["series"] += 1
            for gid, actions in games.items():
                g = meta.get(gid)
                if not g:
                    stats["no_meta"] += 1
                    continue
                stats["games"] += 1
                stats["complete" if sorted(actions) == list(range(1, 21)) else "incomplete"] += 1
                for seq, (kind, team, champ) in sorted(actions.items()):
                    n = "1" if g["team1_id"] == team else "2"
                    w.writerow([sid, gid, g["game_number"], events[sid]["event"], events[sid]["scheduled_start"][:10], g["patch"],
                                g["session_valid"], team, g[f"team{n}_name"], g[f"team{n}_side"], int(g["winner_team_id"] == team), seq, kind, champ])
    print(stats)


if __name__ == "__main__":
    sys.exit(main())
