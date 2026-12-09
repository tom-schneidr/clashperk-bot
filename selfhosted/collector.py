#!/usr/bin/env python3
"""Fetch one complete family roster snapshot from Supercell's public API."""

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


def get_json(url: str, token: str) -> dict:
    request = Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def post_json(url: str, token: str, data: dict) -> dict:
    body = json.dumps(data).encode("utf-8")
    request = Request(url, data=body, method="POST", headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    })
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def run() -> int:
    if not COC_TOKEN or not ADMIN_TOKEN:
        print("Collector configuration is incomplete: API credentials are required.", file=sys.stderr)
        return 2
    config = get_json(f"{API_BASE}/bootstrap", ADMIN_TOKEN)
    clans = config.get("clans", [])
    if not clans:
        print("No clans configured; collector skipped.")
        return 0

    snapshots = []
    for clan in clans:
        tag = str(clan["tag"]).strip().upper()
        encoded = quote(tag, safe="")
        request = Request(
            f"{COC_BASE}/clans/{encoded}/members?limit=200",
            headers={"Authorization": f"Bearer {COC_TOKEN}", "Accept": "application/json"},
        )
        with urlopen(request, timeout=30) as response:
            result = json.load(response)
        members = []
        for item in result.get("items", []):
            profile = {
                "town_hall": item.get("townHallLevel"),
                "trophies": item.get("trophies"),
                "donations": item.get("donations"),
                "received": item.get("donationsReceived"),
                "league": (item.get("league") or {}).get("name"),
                "role": item.get("role"),
            }
            members.append({"player_tag": item["tag"], "player_name": item["name"], "profile": profile})
        snapshots.append({"clan_tag": tag, "members": members})

    # The publisher accepts only the complete family snapshot. Any API failure above
    # exits before mutation, preventing a failed clan request from looking like leavers.
    result = post_json(f"{API_BASE}/collector/snapshot", ADMIN_TOKEN, {"clans": snapshots})
    print(
        "Snapshot saved: "
        f"{result['stored_members']} members, {result['events_created']} events, "
        f"baseline={str(result['baseline']).lower()}"
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(run())
    except HTTPError as exc:
        print(f"Collector request failed with HTTP {exc.code}; no partial snapshot was saved.", file=sys.stderr)
        raise SystemExit(1)
    except (URLError, TimeoutError, KeyError, ValueError, json.JSONDecodeError) as exc:
        print(f"Collector failed ({type(exc).__name__}); no partial snapshot was saved.", file=sys.stderr)
        raise SystemExit(1)
