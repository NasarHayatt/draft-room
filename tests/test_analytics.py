import csv
import io
import math

import pytest

from pipeline import analytics


def game(game_id, winner=None, red_player="bob"):
    result = {
        "id": game_id,
        "date": "2026-01-01",
        "teams": {"a": "Team A", "b": "Team B"},
        "side": {"a": "blue", "b": "red"},
        "actions": [
            {"type": "pick", "team": "a", "champ": "Alpha", "player": "alice"},
            {"type": "pick", "team": "b", "champ": "Beta", "player": red_player},
        ],
    }
    if winner is not None:
        result["won"] = {"a": int(winner == "a"), "b": int(winner == "b")}
    return result


def replay(games):
    walk = analytics.Walk()
    features = {}
    for current in games:
        x, blue, red = walk.features(current)
        features[current["id"]] = x
        if "won" in current:
            walk.update(current, blue, red)
    return features


def test_walk_features_do_not_see_current_result_or_future_games():
    previous = game("previous", winner="a", red_player="old-bob")
    target_without_result = game("target")
    expected = replay([previous, target_without_result])["target"]

    assert expected == pytest.approx([24 / 400, 1 / 9, math.log(2)])
    for winner in ("a", "b"):
        target = game("target", winner=winner)
        later = game("later", winner="b")
        with_result = replay([previous, target])
        with_future = replay([previous, target, later])
        assert with_result["target"] == pytest.approx(expected)
        assert with_future["target"] == pytest.approx(expected)
        assert with_future["later"] != pytest.approx(expected)


def test_build_model_replays_target_before_its_result_and_future(monkeypatch):
    previous = [game(f"previous-{i}", winner="a" if i % 2 == 0 else "b", red_player="old-bob")
                for i in range(190)]
    expected = replay([*previous, game("target")])["target"]
    recorded = []

    class ObservingWalk(analytics.Walk):
        def features(self, current, upto=20):
            result = super().features(current, upto)
            if current["id"] == "target":
                recorded.append(result[0])
            return result

    monkeypatch.setattr(analytics, "Walk", ObservingWalk)
    analytics.build_model([*previous, game("target", winner="a")])
    analytics.build_model([*previous, game("target", winner="b")])
    analytics.build_model([*previous, game("target", winner="a"), game("later", winner="b")])

    assert len(recorded) == 3
    for features in recorded:
        assert features == pytest.approx(expected)


@pytest.mark.parametrize("a_won", [0, 1])
def test_elo_update_is_zero_sum_and_winner_gains(a_won):
    elo = analytics.Elo()
    elo.r["a"], elo.r["b"] = 1600, 1400
    before_a, before_b = elo.r["a"], elo.r["b"]

    elo.update("a", "b", a_won)

    change_a = elo.r["a"] - before_a
    change_b = elo.r["b"] - before_b
    assert change_a == pytest.approx(-change_b)
    assert (change_a if a_won else change_b) > 0
    assert (change_b if a_won else change_a) < 0


def test_champion_form_decays_toward_prior_from_both_sides():
    form = analytics.ChampForm(prior=2, decay=0.5)
    assert form.get("Alpha") == pytest.approx(0.5)
    form.update(game("played", winner="a"))
    assert form.get("Alpha") == pytest.approx(2 / 3)
    assert form.get("Beta") == pytest.approx(1 / 3)

    for _ in range(30):
        before_win = form.get("Alpha")
        before_loss = form.get("Beta")
        form.update({"actions": [], "won": {}})
        assert 0.5 < form.get("Alpha") < before_win
        assert before_loss < form.get("Beta") < 0.5

    assert form.get("Alpha") == pytest.approx(0.5, abs=1e-8)
    assert form.get("Beta") == pytest.approx(0.5, abs=1e-8)


def test_load_games_uses_first_ban_instead_of_reversed_side_labels(monkeypatch):
    fieldnames = "series_id game_id game_number event date patch valid team_id team side won seq type champion".split()
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=fieldnames)
    writer.writeheader()
    for seq in range(20, 0, -1):
        first = analytics.ORDER[seq - 1][0] == "B"
        writer.writerow({
            "series_id": "series", "game_id": "game", "game_number": 1,
            "event": "event", "date": "2026-01-01", "patch": "1.0", "valid": True,
            "team_id": "first" if first else "other", "team": "First" if first else "Other",
            "side": "red" if first else "blue", "won": int(first), "seq": seq,
            "type": "ban" if analytics.ORDER[seq - 1][1] == "b" else "pick",
            "champion": f"Champion{seq}",
        })

    def synthetic_open(path, **kwargs):
        if path == analytics.OUT / "drafts.csv":
            return io.StringIO(stream.getvalue())
        if path == analytics.DATA / "meta/rosters.csv":
            return io.StringIO("title,game_id,team_id,character_name,player_name\n")
        raise AssertionError(f"Unexpected file access: {path}")

    monkeypatch.setattr(analytics, "open", synthetic_open, raising=False)
    games = analytics.load_games()

    assert len(games) == 1
    assert games[0]["actions"][0]["type"] == "ban"
    assert games[0]["actions"][0]["team"] == "first"
    assert games[0]["side"] == {"first": "blue", "other": "red"}


def test_fit_logistic_classifies_separable_data():
    X = [[-3], [-2], [-1], [1], [2], [3]]
    y = [0, 0, 0, 1, 1, 1]

    weights = analytics.fit_logistic(X, y)
    predictions = [int(analytics.predict(weights, x) > 0.5) for x in X]

    assert sum(pred == actual for pred, actual in zip(predictions, y)) / len(y) > 0.9