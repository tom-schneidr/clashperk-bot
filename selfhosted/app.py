#!/usr/bin/env python3
"""Small, dependency-free API for the self-hosted Kreuzritter candidate.

This service deliberately binds to loopback by default. It stores only candidate
configuration and data in its own SQLite database and never reads production
bot files or credentials.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("KR_CANDIDATE_DB", ROOT / "data" / "candidate.sqlite3"))
HOST = os.environ.get("KR_CANDIDATE_HOST", "127.0.0.1")
PORT = int(os.environ.get("KR_CANDIDATE_PORT", "8765"))
ADMIN_TOKEN = os.environ.get("KR_CANDIDATE_ADMIN_TOKEN", "")
TAG_RE = re.compile(r"^#[0289PYLQGRJCUV]{5,}$")
MODULE_KEYS = {
    "rosters", "reminders", "server-logs", "buttons", "auto-roles",
    "giveaways", "tickets", "tasks", "wars", "events", "rankings",
    "legend-live", "season-recaps", "link-parsing", "messages",
}


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA journal_mode = WAL")
    return db


@contextmanager
def database():
    """Commit successful work and always release the SQLite connection."""
    db = connect()
    try:
        yield db
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def initialize() -> None:
    with database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS clans (
                tag TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Family',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS feed_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                player_tag TEXT NOT NULL,
                player_name TEXT NOT NULL,
                kind TEXT NOT NULL CHECK(kind IN ('join','leave','switch','return')),
                from_clan TEXT,
                to_clan TEXT,
                occurred_at TEXT NOT NULL,
                payload TEXT NOT NULL DEFAULT '{}'
            );
            CREATE TABLE IF NOT EXISTS current_memberships (
                player_tag TEXT PRIMARY KEY,
                player_name TEXT NOT NULL,
                clan_tag TEXT NOT NULL REFERENCES clans(tag) ON DELETE CASCADE,
                last_seen TEXT NOT NULL,
                payload TEXT NOT NULL DEFAULT '{}'
            );
            CREATE TABLE IF NOT EXISTS collector_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS clan_activity (
                clan_tag TEXT PRIMARY KEY REFERENCES clans(tag) ON DELETE CASCADE,
                war_data TEXT,
                war_error TEXT,
                war_checked_at TEXT,
                war_success_at TEXT,
                raid_data TEXT,
                raid_error TEXT,
                raid_checked_at TEXT,
                raid_success_at TEXT
            );
            CREATE TABLE IF NOT EXISTS restricted_players (
                player_tag TEXT PRIMARY KEY,
                comment TEXT NOT NULL,
                created_by TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS account_links (
                discord_user_id TEXT NOT NULL,
                player_tag TEXT NOT NULL UNIQUE,
                linked_at TEXT NOT NULL,
                PRIMARY KEY(discord_user_id, player_tag)
            );
            CREATE TABLE IF NOT EXISTS module_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module_key TEXT NOT NULL,
                name TEXT NOT NULL,
                config TEXT NOT NULL DEFAULT '{}',
                enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            INSERT OR IGNORE INTO settings(key, value) VALUES ('show_internal_switches', 'true');
        """)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class PayloadTooLarge(Exception):
    pass


class Handler(BaseHTTPRequestHandler):
    server_version = "KreuzritterCandidate/0.1"

    def log_message(self, fmt: str, *args: object) -> None:
        # Keep normal request logs concise and free of request headers/secrets.
        print(f"{self.log_date_time_string()} {self.client_address[0]} {fmt % args}")

    def send_json(self, status: int, value: object) -> None:
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > 2_000_000:
                if length <= 8_000_000:
                    remaining = length
                    while remaining:
                        chunk = self.rfile.read(min(64_000, remaining))
                        if not chunk:
                            break
                        remaining -= len(chunk)
                self.close_connection = True
                raise PayloadTooLarge
            data = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(data, dict):
                raise ValueError("JSON object required")
            return data
        except PayloadTooLarge:
            raise
        except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
            raise ValueError("Ungültiger JSON-Request") from None

    def authorized(self) -> bool:
        token = self.headers.get("Authorization", "").removeprefix("Bearer ")
        return bool(ADMIN_TOKEN) and token == ADMIN_TOKEN

    def do_GET(self) -> None:  # noqa: N802
        url = urlparse(self.path)
        if url.path == "/api/health":
            return self.send_json(200, {"ok": True, "storage": "sqlite", "write_auth_configured": bool(ADMIN_TOKEN)})
        if url.path == "/api/bootstrap":
            with database() as db:
                clans = [dict(row) for row in db.execute("""SELECT c.tag,c.name,c.category,c.created_at,
                    COUNT(DISTINCT m.player_tag) AS member_count,
                    COUNT(DISTINCT l.player_tag) AS linked_count
                    FROM clans c
                    LEFT JOIN current_memberships m ON m.clan_tag=c.tag
                    LEFT JOIN account_links l ON l.player_tag=m.player_tag
                    GROUP BY c.tag ORDER BY c.name COLLATE NOCASE""")]
                settings = {row["key"]: json.loads(row["value"]) for row in db.execute("SELECT key,value FROM settings")}
                total = db.execute("SELECT COUNT(*) FROM feed_events").fetchone()[0]
                last_collection = db.execute("SELECT value FROM collector_state WHERE key='last_success'").fetchone()
            return self.send_json(200, {"clans": clans, "settings": settings, "feed_event_count": total, "last_collection_at": last_collection[0] if last_collection else None, "data_source": "candidate database"})
        if url.path == "/api/feed":
            query = parse_qs(url.query)
            kind = query.get("kind", [""])[0]
            search = query.get("q", [""])[0].strip()
            limit = min(max(int(query.get("limit", ["100"])[0]), 1), 250)
            clauses, args = [], []
            if kind in {"join", "leave", "switch", "return"}:
                clauses.append("kind = ?"); args.append(kind)
            if search:
                clauses.append("(player_name LIKE ? OR player_tag LIKE ? OR from_clan LIKE ? OR to_clan LIKE ?)")
                args.extend([f"%{search}%"] * 4)
            where = " WHERE " + " AND ".join(clauses) if clauses else ""
            with database() as db:
                rows = db.execute(f"SELECT id,player_tag,player_name,kind,from_clan,to_clan,occurred_at,payload FROM feed_events{where} ORDER BY occurred_at DESC,id DESC LIMIT ?", [*args, limit]).fetchall()
                flagged = {row[0] for row in db.execute("SELECT player_tag FROM restricted_players")}
                settings_row = db.execute("SELECT value FROM settings WHERE key='show_internal_switches'").fetchone()
                clan_names = {row["tag"]: row["name"] for row in db.execute("SELECT tag,name FROM clans")}
            visible = json.loads(settings_row[0]) if settings_row else True
            events = [dict(row) for row in rows if visible or row["kind"] != "switch"]
            for row in events:
                row["payload"] = json.loads(row["payload"])
                row["restricted"] = row["kind"] == "return" and row["player_tag"] in flagged
                row["from_clan_name"] = clan_names.get(row["from_clan"], row["from_clan"])
                row["to_clan_name"] = clan_names.get(row["to_clan"], row["to_clan"])
            return self.send_json(200, {"events": events, "show_internal_switches": visible})
        if url.path == "/api/activity":
            with database() as db:
                rows = db.execute("""SELECT c.tag,c.name,c.category,a.war_data,a.war_error,
                    a.war_checked_at,a.war_success_at,a.raid_data,a.raid_error,
                    a.raid_checked_at,a.raid_success_at
                    FROM clans c LEFT JOIN clan_activity a ON a.clan_tag=c.tag
                    ORDER BY c.name COLLATE NOCASE""").fetchall()
            result = []
            for row in rows:
                item = dict(row)
                item["war"] = json.loads(item.pop("war_data")) if item.get("war_data") else None
                item["raid"] = json.loads(item.pop("raid_data")) if item.get("raid_data") else None
                result.append(item)
            return self.send_json(200, {"clans": result})
        if url.path == "/api/players":
            query = parse_qs(url.query)
            tag = query.get("tag", [""])[0].strip().upper()
            search = query.get("q", [""])[0].strip()
            with database() as db:
                if tag:
                    current = db.execute("SELECT player_tag,player_name,clan_tag,last_seen,payload FROM current_memberships WHERE player_tag=?", (tag,)).fetchone()
                    history = db.execute("SELECT id,player_name,kind,from_clan,to_clan,occurred_at,payload FROM feed_events WHERE player_tag=? ORDER BY occurred_at DESC,id DESC LIMIT 100", (tag,)).fetchall()
                    clans = {row["tag"]: row["name"] for row in db.execute("SELECT tag,name FROM clans")}
                    if not current and not history:
                        return self.send_json(404, {"error": "Spieler ist in den gespeicherten Familiendaten nicht bekannt"})
                    latest = json.loads(history[0]["payload"]) if history else {}
                    member = dict(current) if current else None
                    profile = json.loads(member["payload"]) if member else latest
                    events = []
                    for row in history:
                        item = dict(row)
                        item["payload"] = json.loads(item["payload"])
                        item["from_clan_name"] = clans.get(item["from_clan"], item["from_clan"])
                        item["to_clan_name"] = clans.get(item["to_clan"], item["to_clan"])
                        events.append(item)
                    return self.send_json(200, {
                        "player_tag": tag,
                        "player_name": member["player_name"] if member else history[0]["player_name"],
                        "clan_tag": member["clan_tag"] if member else None,
                        "clan_name": clans.get(member["clan_tag"]) if member else None,
                        "last_seen": member["last_seen"] if member else history[0]["occurred_at"],
                        "profile": profile,
                        "events": events,
                    })
                if not search:
                    return self.send_json(200, {"players": []})
                pattern = f"%{search}%"
                rows = db.execute("""SELECT player_tag,player_name,clan_tag FROM current_memberships
                    WHERE player_name LIKE ? OR player_tag LIKE ?
                    UNION SELECT e.player_tag,e.player_name,NULL FROM feed_events e
                    WHERE (e.player_name LIKE ? OR e.player_tag LIKE ?)
                      AND NOT EXISTS (SELECT 1 FROM current_memberships m WHERE m.player_tag=e.player_tag)
                    ORDER BY player_name COLLATE NOCASE LIMIT 30""", (pattern, pattern, pattern, pattern)).fetchall()
                clans = {row["tag"]: row["name"] for row in db.execute("SELECT tag,name FROM clans")}
                players = [{"player_tag": row["player_tag"], "player_name": row["player_name"], "clan_tag": row["clan_tag"], "clan_name": clans.get(row["clan_tag"])} for row in rows]
            return self.send_json(200, {"players": players})
        if url.path == "/api/links":
            if not self.authorized():
                return self.send_json(403, {"error": "Berechtigung erforderlich"})
            with database() as db:
                rows = db.execute("""SELECT l.discord_user_id,l.player_tag,l.linked_at,
                    COALESCE(m.player_name, e.player_name) AS player_name, m.clan_tag
                    FROM account_links l
                    LEFT JOIN current_memberships m ON m.player_tag=l.player_tag
                    LEFT JOIN (SELECT player_tag,MAX(id) AS event_id FROM feed_events GROUP BY player_tag) latest ON latest.player_tag=l.player_tag
                    LEFT JOIN feed_events e ON e.id=latest.event_id
                    ORDER BY l.linked_at DESC""").fetchall()
                clan_names = {row["tag"]: row["name"] for row in db.execute("SELECT tag,name FROM clans")}
            links = [dict(row) for row in rows]
            for link in links:
                link["clan_name"] = clan_names.get(link["clan_tag"])
            return self.send_json(200, {"links": links})
        if url.path == "/api/restricted":
            if not self.authorized():
                return self.send_json(403, {"error": "Berechtigung erforderlich"})
            with database() as db:
                rows = [dict(row) for row in db.execute("SELECT player_tag,comment,created_by,created_at,updated_at FROM restricted_players ORDER BY updated_at DESC")]
            return self.send_json(200, {"players": rows})
        if url.path == "/api/modules":
            if not self.authorized():
                return self.send_json(403, {"error": "Berechtigung erforderlich"})
            key = parse_qs(url.query).get("key", [""])[0]
            if key not in MODULE_KEYS:
                return self.send_json(400, {"error": "Modul ist ungültig"})
            with database() as db:
                rows = db.execute("SELECT id,module_key,name,config,enabled,created_at,updated_at FROM module_items WHERE module_key=? ORDER BY id DESC", (key,)).fetchall()
            items = [dict(row) for row in rows]
            for item in items:
                item["config"] = json.loads(item["config"])
                item["enabled"] = bool(item["enabled"])
            return self.send_json(200, {"items": items})
        return self.send_json(404, {"error": "Nicht gefunden"})

    def do_POST(self) -> None:  # noqa: N802
        if not self.authorized():
            return self.send_json(403, {"error": "Berechtigung erforderlich"})
        try:
            data = self.read_json()
        except PayloadTooLarge:
            return self.send_json(413, {"error": "Request-Body ist zu groß"})
        except ValueError as error:
            return self.send_json(400, {"error": str(error)})
        if self.path == "/api/clans":
            tag = str(data.get("tag", "")).strip().upper()
            if not tag.startswith("#"):
                tag = "#" + tag
            name = str(data.get("name", "")).strip()
            category = str(data.get("category", "Family")).strip() or "Family"
            if not TAG_RE.fullmatch(tag) or not name or len(name) > 80 or len(category) > 40:
                return self.send_json(400, {"error": "Clanname, Kategorie oder Tag ist ungültig"})
            try:
                with database() as db:
                    db.execute("INSERT INTO clans(tag,name,category,created_at) VALUES(?,?,?,?)", (tag, name, category, now_iso()))
            except sqlite3.IntegrityError:
                return self.send_json(409, {"error": "Dieser Clan ist bereits eingetragen"})
            return self.send_json(201, {"tag": tag, "name": name, "category": category})
        if self.path == "/api/restricted":
            tag = str(data.get("player_tag", "")).strip().upper()
            comment = str(data.get("comment", "")).strip()
            actor = str(data.get("actor", "dashboard-admin")).strip()[:80]
            if not TAG_RE.fullmatch(tag) or not comment or len(comment) > 2_000:
                return self.send_json(400, {"error": "Spieler-Tag und Kommentar sind erforderlich"})
            stamp = now_iso()
            with database() as db:
                db.execute("""INSERT INTO restricted_players(player_tag,comment,created_by,created_at,updated_at)
                    VALUES(?,?,?,?,?) ON CONFLICT(player_tag) DO UPDATE SET comment=excluded.comment,created_by=excluded.created_by,updated_at=excluded.updated_at""",
                    (tag, comment, actor, stamp, stamp))
            return self.send_json(201, {"player_tag": tag, "updated_at": stamp})
        if self.path == "/api/links":
            discord_user_id = str(data.get("discord_user_id", "")).strip()
            tag = str(data.get("player_tag", "")).strip().upper()
            if not discord_user_id.isdigit() or len(discord_user_id) > 22 or not TAG_RE.fullmatch(tag):
                return self.send_json(400, {"error": "Discord-ID oder Spieler-Tag ist ungültig"})
            stamp = now_iso()
            with database() as db:
                member = db.execute("SELECT 1 FROM current_memberships WHERE player_tag=?", (tag,)).fetchone()
                if member is None:
                    return self.send_json(409, {"error": "Spieler ist derzeit in keinem beobachteten Familienclan"})
                try:
                    db.execute("INSERT INTO account_links(discord_user_id,player_tag,linked_at) VALUES(?,?,?)", (discord_user_id, tag, stamp))
                except sqlite3.IntegrityError:
                    owner = db.execute("SELECT discord_user_id FROM account_links WHERE player_tag=?", (tag,)).fetchone()
                    if owner and owner[0] == discord_user_id:
                        return self.send_json(200, {"linked": True, "player_tag": tag, "already_linked": True})
                    return self.send_json(409, {"error": "Dieser Spieler-Account ist bereits mit einem Discord-Mitglied verknüpft"})
            return self.send_json(201, {"linked": True, "player_tag": tag, "linked_at": stamp})
        if self.path == "/api/collector/snapshot":
            snapshots = data.get("clans")
            if not isinstance(snapshots, list) or not snapshots:
                return self.send_json(400, {"error": "Vollständiger Clansnapshot erforderlich"})
            stamp = now_iso()
            incoming: dict[str, tuple[str, str, dict]] = {}
            supplied_clan_tags: set[str] = set()
            for item in snapshots:
                if not isinstance(item, dict):
                    return self.send_json(400, {"error": "Ungültiger Clansnapshot"})
                clan_tag = str(item.get("clan_tag", "")).strip().upper()
                members = item.get("members")
                if not TAG_RE.fullmatch(clan_tag) or not isinstance(members, list):
                    return self.send_json(400, {"error": "Clan-Tag oder Mitgliederliste ist ungültig"})
                if clan_tag in supplied_clan_tags:
                    return self.send_json(400, {"error": "Clan ist im Snapshot doppelt enthalten"})
                supplied_clan_tags.add(clan_tag)
                for member in members:
                    if not isinstance(member, dict):
                        return self.send_json(400, {"error": "Ungültiger Mitgliedseintrag"})
                    tag = str(member.get("player_tag", "")).strip().upper()
                    name = str(member.get("player_name", "")).strip()
                    if not TAG_RE.fullmatch(tag) or not name or len(name) > 100:
                        return self.send_json(400, {"error": "Spieler-Tag oder Name ist ungültig"})
                    if tag in incoming:
                        return self.send_json(400, {"error": "Spieler darf nur in einem Familienclan stehen"})
                    profile = member.get("profile", {})
                    if not isinstance(profile, dict):
                        return self.send_json(400, {"error": "Profilwerte müssen ein JSON-Objekt sein"})
                    incoming[tag] = (name, clan_tag, profile)
            with database() as db:
                db.execute("BEGIN IMMEDIATE")
                expected = {row[0] for row in db.execute("SELECT tag FROM clans")}
                supplied = {str(item.get("clan_tag", "")).strip().upper() for item in snapshots}
                if not expected or supplied != expected:
                    db.rollback()
                    return self.send_json(409, {"error": "Snapshot muss genau alle konfigurierten Clans enthalten", "expected_clans": len(expected)})
                current_rows = {row["player_tag"]: dict(row) for row in db.execute("SELECT player_tag,player_name,clan_tag,last_seen,payload FROM current_memberships")}
                last_success = db.execute("SELECT value FROM collector_state WHERE key='last_success' ").fetchone()
                event_count = 0
                if last_success:
                    # Compute all departures and entries from one complete family snapshot.
                    for tag, old in current_rows.items():
                        if tag not in incoming:
                            db.execute("INSERT INTO feed_events(player_tag,player_name,kind,from_clan,occurred_at,payload) VALUES(?,?,?,?,?,?)",
                                (tag, old["player_name"], "leave", old["clan_tag"], stamp, old["payload"]))
                            event_count += 1
                    for tag, (name, new_clan, profile) in incoming.items():
                        old = current_rows.get(tag)
                        if old is None:
                            prior = db.execute("SELECT 1 FROM feed_events WHERE player_tag=? AND kind='leave' LIMIT 1", (tag,)).fetchone()
                            kind = "return" if prior else "join"
                            payload = {**profile, "previous": bool(prior)}
                            db.execute("INSERT INTO feed_events(player_tag,player_name,kind,to_clan,occurred_at,payload) VALUES(?,?,?,?,?,?)",
                                (tag, name, kind, new_clan, stamp, json.dumps(payload, ensure_ascii=False)))
                            event_count += 1
                        elif old["clan_tag"] != new_clan:
                            db.execute("INSERT INTO feed_events(player_tag,player_name,kind,from_clan,to_clan,occurred_at,payload) VALUES(?,?,?,?,?,?,?)",
                                (tag, name, "switch", old["clan_tag"], new_clan, stamp, json.dumps(profile, ensure_ascii=False)))
                            event_count += 1
                db.execute("DELETE FROM current_memberships")
                for tag, (name, clan_tag, profile) in incoming.items():
                    db.execute("INSERT INTO current_memberships(player_tag,player_name,clan_tag,last_seen,payload) VALUES(?,?,?,?,?)",
                        (tag, name, clan_tag, stamp, json.dumps(profile, ensure_ascii=False)))
                db.execute("INSERT INTO collector_state(key,value) VALUES('last_success',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (stamp,))
                db.commit()
            return self.send_json(200, {"stored_members": len(incoming), "events_created": event_count, "baseline": not bool(last_success), "observed_at": stamp})
        if self.path == "/api/collector/clan-activity":
            snapshots = data.get("clans")
            if not isinstance(snapshots, list) or not snapshots:
                return self.send_json(400, {"error": "Clanaktionen-Snapshot erforderlich"})
            incoming = {}
            for item in snapshots:
                if not isinstance(item, dict):
                    return self.send_json(400, {"error": "Ungültiger Clanaktionen-Eintrag"})
                tag = str(item.get("clan_tag", "")).strip().upper()
                if not TAG_RE.fullmatch(tag) or tag in incoming:
                    return self.send_json(400, {"error": "Clan-Tag fehlt oder ist doppelt"})
                entry = {}
                for kind in ("war", "raid"):
                    value = item.get(kind)
                    error = item.get(f"{kind}_error")
                    if value is not None and not isinstance(value, dict):
                        return self.send_json(400, {"error": f"{kind}-Daten müssen ein JSON-Objekt sein"})
                    if error is not None and (not isinstance(error, str) or len(error) > 60):
                        return self.send_json(400, {"error": f"{kind}-Fehlercode ist ungültig"})
                    if (value is None) == (error is None):
                        return self.send_json(400, {"error": f"Für {kind} genau Daten oder einen Fehlercode angeben"})
                    entry[kind] = value
                    entry[f"{kind}_error"] = error
                incoming[tag] = entry
            stamp = now_iso()
            with database() as db:
                db.execute("BEGIN IMMEDIATE")
                expected = {row[0] for row in db.execute("SELECT tag FROM clans")}
                if not expected or set(incoming) != expected:
                    db.rollback()
                    return self.send_json(409, {"error": "Aktionssnapshot muss genau alle konfigurierten Clans enthalten", "expected_clans": len(expected)})
                for tag, entry in incoming.items():
                    db.execute("""INSERT INTO clan_activity(
                        clan_tag,war_data,war_error,war_checked_at,war_success_at,
                        raid_data,raid_error,raid_checked_at,raid_success_at)
                        VALUES(?,?,?,?,?,?,?,?,?)
                        ON CONFLICT(clan_tag) DO UPDATE SET
                        war_data=CASE WHEN excluded.war_error IS NULL THEN excluded.war_data ELSE clan_activity.war_data END,
                        war_error=excluded.war_error, war_checked_at=excluded.war_checked_at,
                        war_success_at=CASE WHEN excluded.war_error IS NULL THEN excluded.war_success_at ELSE clan_activity.war_success_at END,
                        raid_data=CASE WHEN excluded.raid_error IS NULL THEN excluded.raid_data ELSE clan_activity.raid_data END,
                        raid_error=excluded.raid_error, raid_checked_at=excluded.raid_checked_at,
                        raid_success_at=CASE WHEN excluded.raid_error IS NULL THEN excluded.raid_success_at ELSE clan_activity.raid_success_at END""",
                        (tag, json.dumps(entry["war"], ensure_ascii=False) if entry["war"] is not None else None,
                         entry["war_error"], stamp, stamp if entry["war_error"] is None else None,
                         json.dumps(entry["raid"], ensure_ascii=False) if entry["raid"] is not None else None,
                         entry["raid_error"], stamp, stamp if entry["raid_error"] is None else None))
                db.commit()
            return self.send_json(200, {"stored_clans": len(incoming), "observed_at": stamp})
        if self.path == "/api/modules":
            key = str(data.get("module_key", ""))
            name = str(data.get("name", "")).strip()
            config = data.get("config", {})
            enabled = data.get("enabled", True)
            if key not in MODULE_KEYS or not name or len(name) > 120 or not isinstance(config, dict) or not isinstance(enabled, bool):
                return self.send_json(400, {"error": "Modulkonfiguration ist ungültig"})
            if len(json.dumps(config, ensure_ascii=False)) > 16_000:
                return self.send_json(400, {"error": "Konfiguration ist zu groß"})
            stamp = now_iso()
            with database() as db:
                cursor = db.execute("INSERT INTO module_items(module_key,name,config,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                    (key, name, json.dumps(config, ensure_ascii=False), int(enabled), stamp, stamp))
                item_id = cursor.lastrowid
            return self.send_json(201, {"id": item_id, "module_key": key, "name": name, "config": config, "enabled": enabled, "created_at": stamp, "updated_at": stamp})
        return self.send_json(404, {"error": "Nicht gefunden"})

    def do_PUT(self) -> None:  # noqa: N802
        if not self.authorized():
            return self.send_json(403, {"error": "Berechtigung erforderlich"})
        try:
            data = self.read_json()
        except PayloadTooLarge:
            return self.send_json(413, {"error": "Request-Body ist zu groß"})
        except ValueError as error:
            return self.send_json(400, {"error": str(error)})
        if self.path == "/api/settings":
            allowed = {"show_internal_switches"}
            if not data or set(data) - allowed or not isinstance(data.get("show_internal_switches"), bool):
                return self.send_json(400, {"error": "Einstellung ist ungültig"})
            with database() as db:
                db.execute("INSERT INTO settings(key,value) VALUES('show_internal_switches',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (json.dumps(data["show_internal_switches"]),))
            return self.send_json(200, {"settings": data})
        if self.path == "/api/clans":
            tag = str(data.get("tag", "")).strip().upper()
            name = str(data.get("name", "")).strip()
            category = str(data.get("category", "Familie")).strip() or "Familie"
            if not TAG_RE.fullmatch(tag) or not name or len(name) > 80 or len(category) > 40:
                return self.send_json(400, {"error": "Clanname, Kategorie oder Tag ist ungültig"})
            with database() as db:
                changed = db.execute("UPDATE clans SET name=?,category=? WHERE tag=?", (name, category, tag)).rowcount
            if not changed:
                return self.send_json(404, {"error": "Clan wurde nicht gefunden"})
            return self.send_json(200, {"tag": tag, "name": name, "category": category})
        if self.path == "/api/modules":
            item_id = data.get("id")
            key = str(data.get("module_key", ""))
            name = str(data.get("name", "")).strip()
            config = data.get("config", {})
            enabled = data.get("enabled", True)
            if not isinstance(item_id, int) or key not in MODULE_KEYS or not name or len(name) > 120 or not isinstance(config, dict) or not isinstance(enabled, bool):
                return self.send_json(400, {"error": "Modulkonfiguration ist ungültig"})
            stamp = now_iso()
            with database() as db:
                changed = db.execute("UPDATE module_items SET name=?,config=?,enabled=?,updated_at=? WHERE id=? AND module_key=?",
                    (name, json.dumps(config, ensure_ascii=False), int(enabled), stamp, item_id, key)).rowcount
            if not changed:
                return self.send_json(404, {"error": "Eintrag nicht gefunden"})
            return self.send_json(200, {"id": item_id, "module_key": key, "name": name, "config": config, "enabled": enabled, "updated_at": stamp})
        return self.send_json(404, {"error": "Nicht gefunden"})

    def do_DELETE(self) -> None:  # noqa: N802
        if not self.authorized():
            return self.send_json(403, {"error": "Berechtigung erforderlich"})
        url = urlparse(self.path)
        if url.path == "/api/clans":
            tag = parse_qs(url.query).get("tag", [""])[0].upper()
            with database() as db:
                changed = db.execute("DELETE FROM clans WHERE tag=?", (tag,)).rowcount
            return self.send_json(200 if changed else 404, {"deleted": bool(changed)})
        if url.path == "/api/restricted":
            tag = parse_qs(url.query).get("tag", [""])[0].upper()
            with database() as db:
                changed = db.execute("DELETE FROM restricted_players WHERE player_tag=?", (tag,)).rowcount
            return self.send_json(200 if changed else 404, {"deleted": bool(changed)})
        if url.path == "/api/links":
            tag = parse_qs(url.query).get("tag", [""])[0].strip().upper()
            actor = parse_qs(url.query).get("discord_user_id", [""])[0]
            if not TAG_RE.fullmatch(tag) or not actor.isdigit():
                return self.send_json(400, {"error": "Spieler-Tag oder Discord-ID ist ungültig"})
            with database() as db:
                changed = db.execute("DELETE FROM account_links WHERE player_tag=? AND discord_user_id=?", (tag, actor)).rowcount
            return self.send_json(200 if changed else 404, {"deleted": bool(changed)})
        if url.path == "/api/modules":
            key = parse_qs(url.query).get("key", [""])[0]
            item_id = parse_qs(url.query).get("id", [""])[0]
            if key not in MODULE_KEYS or not item_id.isdigit():
                return self.send_json(400, {"error": "Modul oder Eintrags-ID ist ungültig"})
            with database() as db:
                changed = db.execute("DELETE FROM module_items WHERE id=? AND module_key=?", (int(item_id), key)).rowcount
            return self.send_json(200 if changed else 404, {"deleted": bool(changed)})
        return self.send_json(404, {"error": "Nicht gefunden"})


def main() -> None:
    initialize()
    print(f"Kreuzritter candidate API listening on {HOST}:{PORT}; database={DB_PATH}")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
