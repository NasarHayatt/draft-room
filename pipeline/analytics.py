"""Turn draft rows into scouting numbers and a draft win model.

Input:  data/drafts.csv (from extract_drafts.py) and the data repo's meta/rosters.csv
Output: data/model.json, read by the web app. data/ is git-ignored (licensed data).

Every number we show carries its sample size, so a coach can see how much to trust it.
"""
import csv
import collections
import json
import math
import os
import pathlib

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = pathlib.Path(os.environ.get("STL_DATA_DIR", ROOT.parent / "stl-hackathon-2026-grid-starter"))
OUT = ROOT / "data"

# Pro draft order (seq 1-20) seen by the side that bans first, called "blue" here.
ORDER = "Bb Rb Bb Rb Bb Rb Bp Rp Rp Bp Bp Rp Rb Bb Rb Bb Rp Bp Bp Rp".split()
PHASE = {s: ("ban1" if s <= 6 else "pick1" if s <= 12 else "ban2" if s <= 16 else "pick2") for s in range(1, 21)}


def load_games():
    rows = list(csv.DictReader(open(OUT / "drafts.csv", encoding="utf-8")))
    roster = collections.defaultdict(dict)
    for r in csv.DictReader(open(DATA / "meta/rosters.csv", encoding="utf-8")):
        if r["title"] == "lol":
            roster[(r["game_id"], r["team_id"])][r["character_name"]] = r["player_name"].strip()
    games = collections.defaultdict(list)
    for r in rows:
        games[r["game_id"]].append(r)
    out = []
    for gid, acts in games.items():
        acts.sort(key=lambda r: int(r["seq"]))
        if [int(a["seq"]) for a in acts] != list(range(1, 21)):
            continue  # 19 games with missing draft events are left out
        first = acts[0]["team_id"]
        teams = {a["team_id"]: a["team"] for a in acts}
        if len(teams) != 2:
            continue
        other = next(t for t in teams if t != first)
        side = {first: "blue", other: "red"}  # draft side from draft order (label is flipped in 240 games)
        won = {a["team_id"]: int(a["won"]) for a in acts}
        g = {
            "id": gid, "series": acts[0]["series_id"], "n": int(acts[0]["game_number"]), "event": acts[0]["event"],
            "date": acts[0]["date"], "patch": acts[0]["patch"], "valid": acts[0]["valid"] == "True",
            "teams": teams, "side": side, "won": won,
            "actions": [{"seq": int(a["seq"]), "team": a["team_id"], "type": a["type"], "champ": a["champion"],
                         "player": roster[(gid, a["team_id"])].get(a["champion"]) if a["type"] == "pick" else None}
                        for a in acts],
        }
        if sum(won.values()) != 1:
            continue
        out.append(g)
    out.sort(key=lambda g: (g["date"], g["series"], g["n"]))
    return out


def team_profiles(games):
    """Per team: what they ban, what they pick first, and how drafts change deeper into a series."""
    prof = {}
    by_team = collections.defaultdict(list)
    for g in games:
        for t in g["teams"]:
            by_team[t].append(g)
    for t, gs in by_team.items():
        name = gs[-1]["teams"][t]
        p = {"id": t, "name": name, "games": len(gs), "series": len({g["series"] for g in gs}),
             "wins": sum(g["won"][t] for g in gs), "first": gs[0]["date"], "last": gs[-1]["date"],
             "events": sorted({g["event"] for g in gs}, key=lambda e: e)}
        bans = collections.Counter()
        ban1 = collections.Counter()
        picks = collections.Counter()
        pick_wins = collections.Counter()
        first_phase = collections.Counter()
        banned_against = collections.Counter()
        by_n = collections.defaultdict(lambda: {"games": 0, "picks": collections.Counter(), "bans": collections.Counter()})
        players = collections.defaultdict(lambda: collections.Counter())
        player_wins = collections.defaultdict(lambda: collections.Counter())
        for g in gs:
            bucket = by_n["G1" if g["n"] == 1 else "G2" if g["n"] == 2 else "G3+"]
            bucket["games"] += 1
            for a in g["actions"]:
                mine = a["team"] == t
                if a["type"] == "ban":
                    if mine:
                        bans[a["champ"]] += 1
                        bucket["bans"][a["champ"]] += 1
                        if a["seq"] <= 6:
                            ban1[a["champ"]] += 1
                    else:
                        banned_against[a["champ"]] += 1
                elif mine:
                    picks[a["champ"]] += 1
                    pick_wins[a["champ"]] += g["won"][t]
                    bucket["picks"][a["champ"]] += 1
                    if a["seq"] <= 12:
                        first_phase[a["champ"]] += 1
                    if a["player"]:
                        players[a["player"]][a["champ"]] += 1
                        player_wins[a["player"]][a["champ"]] += g["won"][t]
        n = len(gs)
        p["bans"] = [{"champ": c, "count": k, "rate": k / n, "phase1": ban1[c]} for c, k in bans.most_common(15)]
        p["bannedAgainst"] = [{"champ": c, "count": k, "rate": k / n} for c, k in banned_against.most_common(10)]
        p["picks"] = [{"champ": c, "count": k, "rate": k / n, "wins": pick_wins[c], "phase1": first_phase[c]}
                      for c, k in picks.most_common(25)]
        p["byGame"] = {k: {"games": v["games"],
                           "picks": [{"champ": c, "count": x} for c, x in v["picks"].most_common(8)],
                           "bans": [{"champ": c, "count": x} for c, x in v["bans"].most_common(8)]}
                       for k, v in sorted(by_n.items())}
        p["players"] = sorted(
            [{"name": pl, "games": sum(cs.values()), "distinct": len(cs),
              "pool": [{"champ": c, "count": k, "wins": player_wins[pl][c]} for c, k in cs.most_common(12)]}
             for pl, cs in players.items() if sum(cs.values()) >= 3],
            key=lambda x: -x["games"])[:7]
        prof[t] = p
    return prof


def fearless_shift(games):
    """How picks move when the pool shrinks: priority of a team's G1 favourites in later games."""
    series = collections.defaultdict(list)
    for g in games:
        series[g["series"]].append(g)
    stats = collections.defaultdict(lambda: {"games": 0, "comfortLeft": 0.0, "newChamps": 0, "picks": 0})
    for gs in series.values():
        gs.sort(key=lambda g: g["n"])
        used = set()
        for g in gs:
            key = "G1" if g["n"] == 1 else "G2" if g["n"] == 2 else "G3" if g["n"] == 3 else "G4-5"
            ps = [a["champ"] for a in g["actions"] if a["type"] == "pick"]
            s = stats[key]
            s["games"] += 1
            s["picks"] += len(ps)
            s["usedBefore"] = s.get("usedBefore", 0) + len(used)
            used |= set(ps)
    return {k: {"games": v["games"], "avgChampsAlreadyUsed": round(v["usedBefore"] / v["games"], 1)} for k, v in stats.items()}


# ---------------- draft win model ----------------

class Elo:
    def __init__(self, k=24):
        self.r = collections.defaultdict(lambda: 1500.0)
        self.k = k

    def expect(self, a, b):
        return 1 / (1 + 10 ** ((self.r[b] - self.r[a]) / 400))

    def update(self, a, b, a_won):
        e = self.expect(a, b)
        self.r[a] += self.k * (a_won - e)
        self.r[b] -= self.k * (a_won - e)


def fit_logistic(X, y, l2=1.0, iters=3000, lr=0.1):
    X = np.asarray(X, float)
    y = np.asarray(y, float)
    Xb = np.hstack([np.ones((len(X), 1)), X])
    w = np.zeros(Xb.shape[1])
    for _ in range(iters):
        p = 1 / (1 + np.exp(-Xb @ w))
        grad = Xb.T @ (p - y) / len(y) + l2 * np.r_[0, w[1:]] / len(y)
        w -= lr * grad
    return w


def predict(w, x):
    return float(1 / (1 + math.exp(-(w[0] + sum(a * b for a, b in zip(w[1:], x))))))


class ChampForm:
    """Champion win rate learned only from games already played (no look ahead), with a prior and decay."""

    def __init__(self, prior=8.0, decay=0.995):
        self.w = collections.Counter()
        self.wins = collections.Counter()
        self.prior = prior
        self.decay = decay

    def get(self, c):
        return (self.wins[c] + self.prior * 0.5) / (self.w[c] + self.prior)

    def update(self, g):
        for c in list(self.w):
            self.w[c] *= self.decay
            self.wins[c] *= self.decay
        for a in g["actions"]:
            if a["type"] == "pick":
                self.w[a["champ"]] += 1
                self.wins[a["champ"]] += g["won"][a["team"]]


class Walk:
    """Replays games in date order. features() for a game only sees what happened before it."""

    def __init__(self):
        self.elo = Elo()
        self.form = ChampForm()
        self.history = collections.Counter()

    def features(self, g, upto=20):
        blue = next(t for t, s in g["side"].items() if s == "blue")
        red = next(t for t in g["teams"] if t != blue)
        champ = {blue: 0.0, red: 0.0}
        comf = {blue: [], red: []}
        for a in g["actions"][:upto]:
            if a["type"] != "pick":
                continue
            champ[a["team"]] += self.form.get(a["champ"]) - 0.5
            if a["player"]:
                comf[a["team"]].append(math.log1p(self.history[(a["player"], a["champ"])]))
        mean = lambda x: sum(x) / len(x) if x else 0.0
        return [(self.elo.r[blue] - self.elo.r[red]) / 400, champ[blue] - champ[red], mean(comf[blue]) - mean(comf[red])], blue, red

    def update(self, g, blue, red):
        self.elo.update(blue, red, g["won"][blue])
        self.form.update(g)
        for a in g["actions"]:
            if a["type"] == "pick" and a["player"]:
                self.history[(a["player"], a["champ"])] += 1


def build_model(games):
    """Every feature is computed before the game is played. Fit on the first 80%, score the last 20%."""
    cut = int(len(games) * 0.8)
    walk = Walk()
    X, y, base = [], [], []
    for g in games:
        x, blue, red = walk.features(g)
        X.append(x)
        y.append(g["won"][blue])
        base.append(walk.elo.expect(blue, red))
        walk.update(g, blue, red)
    warm = 150  # skip the first games while ratings are still empty
    w = fit_logistic(X[warm:cut], y[warm:cut])
    w_noch = fit_logistic([x[:1] for x in X[warm:cut]], y[warm:cut])

    def scores(ps, ys):
        ps = np.clip(np.asarray(ps), 1e-6, 1 - 1e-6)
        ys = np.asarray(ys)
        return {"accuracy": round(float(((ps > 0.5) == ys).mean()), 3),
                "logLoss": round(float(-(ys * np.log(ps) + (1 - ys) * np.log(1 - ps)).mean()), 3),
                "brier": round(float(((ps - ys) ** 2).mean()), 3)}

    yt = y[cut:]
    full = [predict(w, x) for x in X[cut:]]
    team_only = [predict(w_noch, x[:1]) for x in X[cut:]]
    # calibration buckets for the write-up
    buckets = []
    for lo in (0.0, 0.4, 0.5, 0.6):
        hi = lo + (0.4 if lo == 0.0 else 0.1 if lo < 0.6 else 0.4)
        idx = [i for i, p in enumerate(full) if lo <= p < hi]
        if idx:
            buckets.append({"from": lo, "to": hi, "games": len(idx), "predicted": round(sum(full[i] for i in idx) / len(idx), 3),
                            "actual": round(sum(yt[i] for i in idx) / len(idx), 3)})
    evaluation = {
        "trainGames": cut - warm, "testGames": len(yt), "testFrom": games[cut]["date"], "testTo": games[-1]["date"],
        "model": scores(full, yt), "teamStrengthOnly": scores(team_only, yt), "eloRaw": scores(base[cut:], yt),
        "coinFlip": scores([0.5] * len(yt), yt), "blueWinRate": round(sum(y) / len(y), 3), "calibration": buckets,
    }
    w_all = fit_logistic(X[warm:], y[warm:])
    return {
        "weights": [round(float(v), 4) for v in w_all],
        "features": ["intercept", "eloDiff/400", "champFormSum", "playerComfortMean"],
        "evaluation": evaluation,
        "champForm": {c: round(walk.form.get(c), 4) for c in sorted(walk.form.w)},
        "champGames": {c: round(v, 1) for c, v in sorted(walk.form.w.items())},
        "elo": {t: round(r, 1) for t, r in walk.elo.r.items()},
        "comfort": {f"{p}|{c}": n for (p, c), n in walk.history.items()},
    }


def main():
    games = load_games()
    valid = [g for g in games if g["valid"]]
    model = {
        "generated": max(g["date"] for g in games),
        "counts": {"games": len(games), "validGames": len(valid), "series": len({g["series"] for g in games})},
        "order": ORDER,
        "teams": team_profiles(valid),
        "fearless": fearless_shift(valid),
        "winModel": build_model(valid),
        "series": [{"id": s, "games": [{"n": g["n"], "date": g["date"], "patch": g["patch"], "teams": g["teams"],
                                         "side": g["side"], "won": g["won"], "actions": g["actions"]}
                                        for g in valid if g["series"] == s]}
                   for s in sorted({g["series"] for g in valid})],
    }
    json.dump(model, open(OUT / "model.json", "w", encoding="utf-8"), separators=(",", ":"))
    ev = model["winModel"]["evaluation"]
    print(json.dumps(model["counts"]), json.dumps(model["fearless"]))
    print(json.dumps(ev, indent=1))
    print("weights", model["winModel"]["weights"])
    c9 = next(p for p in model["teams"].values() if "Cloud9" in p["name"])
    print(c9["name"], c9["games"], c9["wins"], [b["champ"] for b in c9["bans"][:6]], [p["name"] for p in c9["players"]])


if __name__ == "__main__":
    main()
