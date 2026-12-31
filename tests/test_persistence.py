"""Persistence is generated from public timestamps, independent of network and model services."""
import datetime as dt
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import persistence as p


class PersistenceTests(unittest.TestCase):
    now = dt.datetime(2027, 1, 4, 0, 0, tzinfo=dt.timezone.utc)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dest = self.root / "persistence.json"
        for repo, folder in p.SOURCES:
            (self.root / repo / folder).mkdir(parents=True)

    def post(self, key="first", stamp="2026-10-05T00:00:01+08:00", channel=1,
             status="published", visibility="public"):
        repo, folder = p.SOURCES[channel - 1]
        path = self.root / repo / folder / stamp[:4] / stamp[5:7] / key / "index.md"
        path.parent.mkdir(parents=True)
        path.write_text(f"---\nid: {key}\nstatus: {status}\nvisibility: {visibility}\n"
                        f"extra:\n  published_at: '{stamp}'\n---\nnever export this text")

    def test_public_markers_cross_year(self):
        self.post()
        self.post("old", "2026-10-04T23:59:59+08:00")
        self.post("draft", status="draft")
        self.post("private", visibility="private")
        self.post("no-time", "2026-12-06")
        self.post("future", "2027-01-04T08:00:01+08:00")
        self.post("clip", "2027-01-04T00:00:00Z", channel=5)
        snapshot = p.extract(self.root, self.now)
        self.assertEqual(snapshot, {"origin": "2026-10-05", "end": "2027-01-04", "days": 92,
                                    "data": [[0, 1, 1, "first"], [91, 28800, 5, "clip"]]})
        self.assertEqual(p.first_day(dt.date(2028, 5, 31)), dt.date(2028, 3, 1))

    def test_monday_gate_and_retries(self):
        self.post()
        p.refresh(self.dest, self.now - dt.timedelta(days=1), self.root)
        old = self.dest.read_bytes()
        with patch.object(p, "checkout", side_effect=subprocess.TimeoutExpired("git", 60)) as fetch:
            self.assertFalse(p.refresh(self.dest, self.now - dt.timedelta(seconds=1)))
            fetch.assert_not_called()
            with self.assertRaises(subprocess.TimeoutExpired):
                p.refresh(self.dest, self.now)
            self.assertEqual(self.dest.read_bytes(), old)
            self.assertTrue(p.refresh(self.dest, self.now, self.root))
            self.assertFalse(p.refresh(self.dest, self.now + dt.timedelta(days=6)))
            fetch.assert_called_once()

    def test_empty_or_malformed_sources_cannot_erase_cache(self):
        self.post()
        p.refresh(self.dest, self.now, self.root)
        old = self.dest.read_bytes()
        with self.assertRaises(ValueError):
            p.refresh(self.dest, self.now + dt.timedelta(days=7), self.root)
        self.assertEqual(old, self.dest.read_bytes())
        for record in ([0, 0, 0, "a"], [92, 0, 1, "a"], [0, 86400, 1, "a"], [0, 0, 1, "</script>"]):
            with self.subTest(record=record), self.assertRaises(ValueError):
                p.validate({**json.loads(old), "data": [record]})
