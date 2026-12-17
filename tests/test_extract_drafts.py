import io
import json

from pipeline import extract_drafts


def test_drafts_extracts_character_events_from_synthetic_series(monkeypatch):
    events = {
        "events": [
            {
                "type": "team-banned-character",
                "target": {"state": {"name": "Alpha"}},
                "seriesStateDelta": {"games": [{"id": "game1", "draftActions": [
                    {"sequenceNumber": "1", "type": "ban", "drafter": {"id": "first"}},
                ]}]},
            },
            {
                "type": "team-picked-character",
                "target": {"state": {"name": "Beta"}},
                "seriesStateDelta": {"games": [{"id": "game2", "draftActions": [
                    {"sequenceNumber": "7", "type": "pick", "drafter": {"id": "other"}},
                ]}]},
            },
            {"type": "unrelated-character-event"},
            {"type": "team-picked-character", "target": {"state": {"name": "Unused"}}},
        ],
    }
    content = 'not a character event\n' + json.dumps(events) + '\n'

    def synthetic_open(path, mode, encoding):
        assert path == extract_drafts.DATA / "synthetic.jsonl.zst"
        assert mode == "rt"
        assert encoding == "utf-8"
        return io.StringIO(content)

    monkeypatch.setattr(extract_drafts.zstd, "open", synthetic_open)
    series_id, games = extract_drafts.drafts({"series_id": "series", "file": "synthetic.jsonl.zst"})

    assert series_id == "series"
    assert games == {
        "game1": {1: ("ban", "first", "Alpha")},
        "game2": {7: ("pick", "other", "Beta")},
    }