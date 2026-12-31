"""Refresh FS-57's three-month Blog trace on the first build after Monday 08:00 UTC+8."""
import argparse
import calendar
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

import yaml

TZ = dt.timezone(dt.timedelta(hours=8))
DEST = Path(__file__).resolve().parents[1] / "store" / "persistence.json"
# The order is the channel order on the terminal, starting at 1.
SOURCES = (
    ("fivsevn-flux", "flux"),
    ("fivsevn-savour", "savour"),
    ("fivsevn-devlog", "natsci/fieldlog"),
    ("fivsevn-roll", "stills"),
    ("fivsevn-roll", "motion"),
)


def first_day(end):
    """Exclude the corresponding day three months ago, clipping to month end."""
    year, month = divmod(end.year * 12 + end.month - 4, 12)
    cutoff = dt.date(year, month + 1, min(end.day, calendar.monthrange(year, month + 1)[1]))
    return cutoff + dt.timedelta(days=1)


def validate(snapshot):
    """Accept only the minimal, URL-safe data needed by the browser."""
    if not isinstance(snapshot, dict) or set(snapshot) != {"origin", "end", "days", "data"}:
        raise ValueError("Unexpected Persistence snapshot fields")
    if not isinstance(snapshot["end"], str):
        raise ValueError("Invalid Persistence end date")
    end = dt.date.fromisoformat(snapshot["end"])
    start = first_day(end)
    days = (end - start).days + 1
    if (str(end) != snapshot["end"] or str(start) != snapshot["origin"]
            or type(snapshot["days"]) is not int or days != snapshot["days"]):
        raise ValueError("Incorrect Persistence window")
    rows = snapshot["data"]
    if not isinstance(rows, list) or not rows:
        raise ValueError("No public dated records")
    seen = set()
    for row in rows:
        if not isinstance(row, list) or len(row) != 4:
            raise ValueError("Invalid Persistence record")
        day, seconds, channel, key = row
        if (type(day) is not int or not 0 <= day < days
                or type(seconds) is not int or not 0 <= seconds < 86400
                or type(channel) is not int or not 1 <= channel <= len(SOURCES)
                or not isinstance(key, str) or not re.fullmatch(r"[-_a-zA-Z0-9.]+", key)
                or key in (".", "..") or (channel, key) in seen):
            raise ValueError("Invalid or duplicate Persistence marker")
        seen.add((channel, key))
    if rows != sorted(rows):
        raise ValueError("Unordered Persistence records")
    return snapshot


def checkout(root):
    """Read only post metadata files from four public repositories."""
    for repo in dict.fromkeys(repo for repo, _ in SOURCES):
        owner = "fivsevn-agy" if repo == "fivsevn-devlog" else "fivsevn"
        patterns = [f"/{folder}/????/*/*/index.md" for name, folder in SOURCES if name == repo]
        for args in (
            ["clone", "--quiet", "--filter=blob:none", "--no-checkout", "--depth=1",
             "--single-branch", "--branch=main", f"https://github.com/{owner}/{repo}.git", repo],
            ["-C", repo, "sparse-checkout", "set", "--no-cone", *patterns],
            ["-C", repo, "checkout", "--quiet", "main"],
        ):
            subprocess.run(["git", "-c", "credential.helper=", *args], cwd=root,
                           env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, check=True, timeout=60)


def extract(root, now):
    root = root.resolve()
    end = now.astimezone(TZ).date()
    start = first_day(end)
    rows = []
    for channel, (repo, folder) in enumerate(SOURCES, 1):
        section = root / repo / folder
        if not section.is_dir():
            raise FileNotFoundError(section)
        for year in range(start.year, end.year + 1):
            for path in (section / str(year)).glob("*/*/index.md"):
                if path.resolve() != path.absolute():
                    raise ValueError("Unexpected symlink in blog sources")
                match = re.match(r"\A---[ \t]*\n(.*?)^---[ \t]*$", path.read_text(encoding="utf-8-sig"), re.M | re.S)
                if not match:
                    raise ValueError("Missing blog front matter")
                meta = yaml.load(match[1], Loader=yaml.BaseLoader)
                if meta["status"] != "published" or meta["visibility"] != "public":
                    continue
                stamp = meta.get("extra", {}).get("published_at", "")
                if not re.match(r"^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d", stamp):
                    continue
                published = dt.datetime.fromisoformat(stamp.replace("Z", "+00:00"))
                if published.tzinfo is None:
                    raise ValueError("Missing publication time zone")
                published = published.astimezone(TZ)
                if published > now or published.date() < start:
                    continue
                key = meta["id"]
                if folder not in ("stills", "motion") and path.parent.name != key:
                    raise ValueError("Post ID and URL disagree")
                if path.parent.parent.relative_to(section).as_posix() != published.strftime("%Y/%m"):
                    raise ValueError("Post date and URL disagree")
                seconds = published.hour * 3600 + published.minute * 60 + published.second
                rows.append([(published.date() - start).days, seconds, channel, key])
    return validate({"origin": str(start), "end": str(end), "days": (end - start).days + 1, "data": sorted(rows)})


def refresh(dest, now, root=None, force=False):
    now = now.astimezone(TZ)
    if dest.exists() and not force:
        last = validate(json.loads(dest.read_text()))["end"]
        week = (now - dt.timedelta(hours=8)).date()
        monday = week - dt.timedelta(days=week.weekday())
        if last >= monday.isoformat():
            return False
    if root is None:
        with TemporaryDirectory() as directory:
            checkout(Path(directory))
            snapshot = extract(Path(directory), now)
    else:
        snapshot = extract(root, now)
    temp = dest.with_suffix(".tmp")
    temp.write_text(json.dumps(snapshot, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(dest)
    print("Persistence", snapshot["origin"], snapshot["end"], len(snapshot["data"]), "records")
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, help="Read local checkouts instead of GitHub")
    parser.add_argument("--force", action="store_true", help="Refresh even when this week is cached")
    args = parser.parse_args()
    try:
        refresh(DEST, dt.datetime.now(TZ), args.root, args.force)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError, yaml.YAMLError) as error:
        # Do not log remote document values or replace the last valid snapshot on failure.
        if args.force or not DEST.is_file():
            raise
        validate(json.loads(DEST.read_text()))
        print(f"::warning::Persistence refresh failed ({type(error).__name__}). Keeping previous trace for retry.")


if __name__ == "__main__":
    main()
