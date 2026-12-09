#!/usr/bin/env python3
"""Poll clan profiles, current wars and capital raid data using the official API."""

from __future__ import annotations

import json
import os
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

API_BASE = os.environ.get("KR_CANDIDATE_API", "http://127.0.0.1:8765/api").rstrip("/")
COC_BASE = os.environ.get("COC_API_BASE", "https://api.clashofclans.com/v1").rstrip("/")
COC_TOKEN = os.environ.get("COC_API_TOKEN", "")
ADMIN_TOKEN = os.environ.get("KR_CANDIDATE_ADMIN_TOKEN", "")


def get_local(path: str) -> dict:
    request = Request(f"{API_BASE}{path}", headers={
        "Authorization": f"Bearer {ADMIN_TOKEN}", "Accept": "application/json"
    })
    with urlopen(request, timeout=15) as response:
        return json.load(response)


def get_game_data(path: str) -> tuple[dict | None, str | None]:
    request = Request(f"{COC_BASE}{path}", headers={
        "Authorization": f"Bearer {COC_TOKEN}", "Accept": "application/json"
    })
    try:
        with urlopen(request, timeout=20) as response:
            payload = json.load(response)
        if not isinstance(payload, dict):
            return None, "invalid_response"
        return payload, None
    except HTTPError as error:
        return None, f"http_{error.code}"
    except (URLError, TimeoutError, json.JSONDecodeError, UnicodeDecodeError):
        return None, "unavailable"


def post_local(payload: dict) -> dict:
    request = Request(f"{API_BASE}/collector/clan-activity", data=json.dumps(payload).encode("utf-8"), method="POST", headers={
        "Authorization": f"Bearer {ADMIN_TOKEN}", "Content-Type": "application/json", "Accept": "application/json"
    })
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def run() -> int:
    if not COC_TOKEN or not ADMIN_TOKEN:
        print("Activity collector configuration is incomplete; credentials are required.", file=sys.stderr)
        return 2
    clans = get_local("/bootstrap").get("clans", [])
    if not clans:
        print("No clans configured; activity collection skipped.")
        return 0

    entries = []
    for clan in clans:
        tag = str(clan["tag"]).strip().upper()
        encoded = quote(tag, safe="")
        profile, profile_error = get_game_data(f"/clans/{encoded}")
        war, war_error = get_game_data(f"/clans/{encoded}/currentwar")
        raid, raid_error = get_game_data(f"/clans/{encoded}/capitalraidseasons?limit=1")
        entries.append({
            "clan_tag": tag,
            "clan": profile,
            "clan_error": profile_error,
            "war": war,
            "war_error": war_error,
            "raid": raid,
            "raid_error": raid_error,
        })

    result = post_local({"clans": entries})
    failures = sum(int(item["clan_error"] is not None) + int(item["war_error"] is not None) + int(item["raid_error"] is not None) for item in entries)
    print(f"Clan activity saved: {result['stored_clans']} clans, {result['clan_progress_events_created']} progress events, {failures} unavailable endpoints.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(run())
    except HTTPError as error:
        print(f"Activity collection failed with HTTP {error.code}; no partial batch was saved.", file=sys.stderr)
        raise SystemExit(1)
    except (URLError, TimeoutError, KeyError, ValueError, json.JSONDecodeError) as error:
        print(f"Activity collection failed ({type(error).__name__}); no partial batch was saved.", file=sys.stderr)
        raise SystemExit(1)
