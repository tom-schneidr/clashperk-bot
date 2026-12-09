#!/usr/bin/env python3
"""Private test-server publisher and moderation commands for the candidate."""

from __future__ import annotations

import asyncio
import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

import discord
from discord import app_commands
from discord.ext import commands, tasks

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("KR_CANDIDATE_DB", ROOT / "data" / "candidate.sqlite3"))
BOT_TOKEN = os.environ.get("DISCORD_BOT_TOKEN", "")
ADMIN_TOKEN = os.environ.get("KR_CANDIDATE_ADMIN_TOKEN", "")
API_BASE = os.environ.get("KR_CANDIDATE_API", "http://127.0.0.1:8765/api").rstrip("/")
SERVER_ID = int(os.environ.get("KR_CANDIDATE_DISCORD_SERVER_ID", "0"))
FEED_CHANNEL_ID = int(os.environ.get("KR_CANDIDATE_FEED_CHANNEL_ID", "0"))
PRIVILEGED_ROLE_IDS = {
    int(value) for value in os.environ.get("KR_CANDIDATE_LEADERSHIP_ROLE_IDS", "").split(",") if value.strip().isdigit()
}


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.execute("PRAGMA journal_mode=WAL")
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


def api_call(method: str, path: str, payload: dict | None = None) -> dict:
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Authorization": f"Bearer {ADMIN_TOKEN}", "Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = Request(f"{API_BASE}{path}", data=body, method=method, headers=headers)
    with urlopen(request, timeout=15) as response:
        return json.load(response)


def may_manage(interaction: discord.Interaction) -> bool:
    if interaction.guild_id != SERVER_ID or interaction.guild is None:
        return False
    permissions = interaction.user.guild_permissions
    if permissions.administrator or permissions.manage_guild:
        return True
    return any(role.id in PRIVILEGED_ROLE_IDS for role in getattr(interaction.user, "roles", []))


class RestrictedNoteView(discord.ui.View):
    def __init__(self) -> None:
        super().__init__(timeout=None)

    @discord.ui.button(label="Sperrvermerk ansehen", style=discord.ButtonStyle.secondary, custom_id="kr-candidate:restricted-note")
    async def show_note(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        if not may_manage(interaction):
            await interaction.response.send_message("Dafür hast du keine Berechtigung.", ephemeral=True)
            return
        tag = ""
        if interaction.message and interaction.message.embeds:
            footer = interaction.message.embeds[0].footer.text or ""
            tag = footer.removeprefix("Spieler-Tag: ")
        if not tag:
            await interaction.response.send_message("Der Sperrvermerk konnte nicht zugeordnet werden.", ephemeral=True)
            return
        try:
            result = await asyncio.to_thread(api_call, "GET", "/restricted")
            record = next((item for item in result["players"] if item["player_tag"] == tag), None)
        except Exception:
            await interaction.response.send_message("Der private Sperrvermerk ist gerade nicht erreichbar.", ephemeral=True)
            return
        if record is None:
            await interaction.response.send_message("Für diesen Spieler besteht kein aktiver Sperrvermerk.", ephemeral=True)
            return
        await interaction.response.send_message(
            f"🔒 **Interner Sperrvermerk für {tag}**\n{record['comment']}",
            ephemeral=True,
            allowed_mentions=discord.AllowedMentions.none(),
        )


class CandidateBot(commands.Bot):
    async def setup_hook(self) -> None:
        if SERVER_ID <= 0 or FEED_CHANNEL_ID <= 0:
            raise RuntimeError("Candidate server and feed channel IDs are required.")
        self.add_view(RestrictedNoteView())
        await self.tree.sync(guild=discord.Object(id=SERVER_ID))
        with database() as db:
            db.execute("CREATE TABLE IF NOT EXISTS bot_state(key TEXT PRIMARY KEY,value TEXT NOT NULL)")
            db.execute("INSERT OR IGNORE INTO bot_state(key,value) SELECT 'feed_cursor', CAST(COALESCE(MAX(id),0) AS TEXT) FROM feed_events")
            db.execute("INSERT OR IGNORE INTO bot_state(key,value) SELECT 'clan_activity_cursor', CAST(COALESCE(MAX(id),0) AS TEXT) FROM clan_events")
            db.execute("INSERT OR IGNORE INTO bot_state(key,value) SELECT 'clan_progress_cursor', CAST(COALESCE(MAX(id),0) AS TEXT) FROM clan_progress_events")
        self.publish_feed.start()

    @tasks.loop(seconds=60)
    async def publish_feed(self) -> None:
        channel = self.get_channel(FEED_CHANNEL_ID)
        if not isinstance(channel, discord.TextChannel) or channel.guild.id != SERVER_ID:
            print("Candidate feed destination check failed; no message sent.")
            return
        with database() as db:
            db.execute("CREATE TABLE IF NOT EXISTS bot_state(key TEXT PRIMARY KEY,value TEXT NOT NULL)")
            cursor = db.execute("SELECT value FROM bot_state WHERE key='feed_cursor'").fetchone()
            if cursor is None:
                highest = db.execute("SELECT COALESCE(MAX(id),0) FROM feed_events").fetchone()[0]
                db.execute("INSERT INTO bot_state(key,value) VALUES('feed_cursor',?)", (str(highest),))
                return
            rows = db.execute(
                "SELECT id,player_tag,player_name,kind,from_clan,to_clan,occurred_at,payload FROM feed_events WHERE id>? ORDER BY id LIMIT 20",
                (int(cursor[0]),),
            ).fetchall()
            progress_cursor = db.execute("SELECT value FROM bot_state WHERE key='clan_progress_cursor'").fetchone()
            if progress_cursor is None:
                highest = db.execute("SELECT COALESCE(MAX(id),0) FROM clan_progress_events").fetchone()[0]
                db.execute("INSERT INTO bot_state(key,value) VALUES('clan_progress_cursor',?)", (str(highest),))
                progress_rows = []
            else:
                progress_rows = db.execute("""SELECT id,clan_tag,clan_name,kind,before_value,after_value,occurred_at
                    FROM clan_progress_events WHERE id>? ORDER BY id LIMIT 20""", (int(progress_cursor[0]),)).fetchall()
            activity_cursor = db.execute("SELECT value FROM bot_state WHERE key='clan_activity_cursor'").fetchone()
            if activity_cursor is None:
                highest = db.execute("SELECT COALESCE(MAX(id),0) FROM clan_events").fetchone()[0]
                db.execute("INSERT INTO bot_state(key,value) VALUES('clan_activity_cursor',?)", (str(highest),))
                activity_rows = []
            else:
                activity_rows = db.execute("""SELECT e.id,e.player_tag,e.player_name,e.clan_tag,c.name,e.kind,
                    e.before_value,e.after_value,e.occurred_at
                    FROM clan_events e JOIN clans c ON c.tag=e.clan_tag
                    WHERE e.id>? ORDER BY e.id LIMIT 20""", (int(activity_cursor[0]),)).fetchall()
        for event in rows:
            event_id, tag, name, kind, from_clan, to_clan, occurred, raw_payload = event
            with database() as db:
                switch_setting = db.execute("SELECT value FROM settings WHERE key='show_internal_switches'").fetchone()
                flagged = kind == "return" and db.execute("SELECT 1 FROM restricted_players WHERE player_tag=?", (tag,)).fetchone() is not None
            if kind == "switch" and switch_setting and json.loads(switch_setting[0]) is False:
                await self.advance(event_id)
                continue
            profile = json.loads(raw_payload)
            embed = discord.Embed(title=f"{name} ({tag})", timestamp=datetime.fromisoformat(occurred))
            if flagged:
                embed.color = 0xC1121F
                embed.description = f"{name} ist {to_clan} beigetreten."
                embed.add_field(name="🔒 Rückkehr bitte prüfen", value="Interner Hinweis für die Clanführung", inline=False)
                embed.set_footer(text=f"Spieler-Tag: {tag}")
                view = RestrictedNoteView()
                view.add_item(discord.ui.Button(label="Profil ansehen", style=discord.ButtonStyle.link, url=self.profile_url(tag)))
            elif kind == "switch":
                embed.color = 0x6B7280
                embed.description = f"{from_clan} → {to_clan}"
                embed.set_footer(text="Kreuzritter · Familienverlauf")
                view = self.profile_view(tag)
            elif kind == "leave":
                embed.color = 0xE67E22
                embed.description = f"{name} hat {from_clan} verlassen."
                embed.set_footer(text="Kreuzritter · Familienverlauf")
                view = self.profile_view(tag)
            else:
                embed.color = 0x2ECC71
                embed.description = f"{name} ist {to_clan} beigetreten."
                if kind == "return" or profile.get("previous"):
                    embed.add_field(name="↩️ Früher in der Clanfamilie", value="Der Spieler war bereits Teil der Familie.", inline=False)
                embed.set_footer(text="Kreuzritter · Familienverlauf")
                view = self.profile_view(tag)
            values = [("Rathaus", profile.get("town_hall")), ("Trophäen", profile.get("trophies")), ("Spenden", profile.get("donations")), ("Empfangen", profile.get("received"))]
            facts = " · ".join(f"{key}: {value}" for key, value in values if value is not None)
            if facts:
                embed.add_field(name="Spielerdaten", value=facts, inline=False)
            await channel.send(embed=embed, view=view, allowed_mentions=discord.AllowedMentions.none())
            await self.advance(event_id)
        for event in progress_rows:
            event_id, clan_tag, clan_name, kind, before_value, after_value, occurred = event
            if kind == "clan_level_upgrade":
                description = f"Clan-Level von **{before_value}** auf **{after_value}** erhöht."
            else:
                description = f"Hauptstadthalle von **{before_value}** auf **{after_value}** verbessert."
            embed = discord.Embed(
                title=clan_name,
                description=description,
                color=0x3498DB,
                timestamp=datetime.fromisoformat(occurred),
            )
            embed.set_footer(text=f"Clan-Fortschritt · {clan_tag}")
            await channel.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())
            await self.advance_progress(event_id)
        for event in activity_rows:
            event_id, tag, name, clan_tag, clan_name, kind, before_value, after_value, occurred = event
            if kind == "role_change":
                description = f"Rolle geändert: **{self.role_name(before_value)}** → **{self.role_name(after_value)}**."
            else:
                description = f"Rathaus von **{before_value}** auf **{after_value}** verbessert."
            embed = discord.Embed(
                title=f"{name} ({tag})",
                description=description,
                color=0x3498DB,
                timestamp=datetime.fromisoformat(occurred),
            )
            embed.add_field(name="Clan", value=clan_name, inline=False)
            embed.set_footer(text=f"Clan-Verlauf · {clan_tag}")
            await channel.send(embed=embed, view=self.profile_view(tag), allowed_mentions=discord.AllowedMentions.none())
            await self.advance_clan_activity(event_id)

    @staticmethod
    def profile_url(tag: str) -> str:
        return f"https://link.clashofclans.com/en?action=OpenPlayerProfile&tag={tag.removeprefix('#')}"

    def profile_view(self, tag: str) -> discord.ui.View:
        view = discord.ui.View(timeout=None)
        view.add_item(discord.ui.Button(label="Profil ansehen", style=discord.ButtonStyle.link, url=self.profile_url(tag)))
        return view

    @staticmethod
    def role_name(role: str) -> str:
        return {"member": "Mitglied", "elder": "Ältester", "coLeader": "Co-Leader", "leader": "Anführer"}.get(role, role)

    async def advance(self, event_id: int) -> None:
        with database() as db:
            db.execute("INSERT INTO bot_state(key,value) VALUES('feed_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (str(event_id),))

    async def advance_progress(self, event_id: int) -> None:
        with database() as db:
            db.execute("INSERT INTO bot_state(key,value) VALUES('clan_progress_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (str(event_id),))

    async def advance_clan_activity(self, event_id: int) -> None:
        with database() as db:
            db.execute("INSERT INTO bot_state(key,value) VALUES('clan_activity_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (str(event_id),))

    @publish_feed.before_loop
    async def before_publish_feed(self) -> None:
        await self.wait_until_ready()


intents = discord.Intents.default()
bot = CandidateBot(command_prefix="!", intents=intents)
guild_scope = discord.Object(id=SERVER_ID) if SERVER_ID > 0 else None


@bot.tree.command(name="sperrvermerk_setzen", description="Setzt einen privaten familienweiten Sperrvermerk.", guild=guild_scope)
@app_commands.describe(spieler_tag="Clash-of-Clans-Spieler-Tag", kommentar="Interne Begründung für die Clanführung")
async def set_restricted(interaction: discord.Interaction, spieler_tag: str, kommentar: str) -> None:
    if not may_manage(interaction):
        await interaction.response.send_message("Dafür hast du keine Berechtigung.", ephemeral=True)
        return
    try:
        await asyncio.to_thread(api_call, "POST", "/restricted", {"player_tag": spieler_tag, "comment": kommentar, "actor": f"discord:{interaction.user.id}"})
    except Exception:
        await interaction.response.send_message("Der Sperrvermerk konnte nicht gespeichert werden.", ephemeral=True)
        return
    await interaction.response.send_message(f"Sperrvermerk für {spieler_tag} gespeichert.", ephemeral=True)


@bot.tree.command(name="sperrvermerk_aufheben", description="Hebt einen familienweiten Sperrvermerk auf.", guild=guild_scope)
@app_commands.describe(spieler_tag="Clash-of-Clans-Spieler-Tag")
async def unset_restricted(interaction: discord.Interaction, spieler_tag: str) -> None:
    if not may_manage(interaction):
        await interaction.response.send_message("Dafür hast du keine Berechtigung.", ephemeral=True)
        return
    try:
        await asyncio.to_thread(api_call, "DELETE", f"/restricted?tag={quote(spieler_tag.strip().upper(), safe='')}")
    except Exception:
        await interaction.response.send_message("Der Sperrvermerk konnte nicht aufgehoben werden.", ephemeral=True)
        return
    await interaction.response.send_message(f"Sperrvermerk für {spieler_tag} aufgehoben.", ephemeral=True)


@bot.tree.command(name="account_verknuepfen", description="Verknüpft deinen CoC-Account mit Discord.", guild=guild_scope)
@app_commands.describe(spieler_tag="Dein Clash-of-Clans-Spieler-Tag")
async def link_account(interaction: discord.Interaction, spieler_tag: str) -> None:
    if interaction.guild_id != SERVER_ID or interaction.guild is None:
        await interaction.response.send_message("Dieser Befehl ist nur im eingerichteten Kandidatenserver verfügbar.", ephemeral=True)
        return
    try:
        result = await asyncio.to_thread(api_call, "POST", "/links", {
            "discord_user_id": str(interaction.user.id),
            "player_tag": spieler_tag,
        })
    except Exception:
        await interaction.response.send_message("Der Account konnte nicht verknüpft werden. Prüfe, ob der Spieler aktuell in einem Familienclan ist.", ephemeral=True)
        return
    suffix = " Dieser Account war bereits verknüpft." if result.get("already_linked") else ""
    await interaction.response.send_message(f"{result['player_tag']} ist jetzt mit deinem Discord-Account verknüpft.{suffix}", ephemeral=True)


@bot.tree.command(name="account_trennen", description="Trennt einen deiner verknüpften CoC-Accounts.", guild=guild_scope)
@app_commands.describe(spieler_tag="Dein Clash-of-Clans-Spieler-Tag")
async def unlink_account(interaction: discord.Interaction, spieler_tag: str) -> None:
    if interaction.guild_id != SERVER_ID or interaction.guild is None:
        await interaction.response.send_message("Dieser Befehl ist nur im eingerichteten Kandidatenserver verfügbar.", ephemeral=True)
        return
    path = f"/links?tag={quote(spieler_tag.strip().upper(), safe='')}&discord_user_id={interaction.user.id}"
    try:
        await asyncio.to_thread(api_call, "DELETE", path)
    except Exception:
        await interaction.response.send_message("Dieser Tag ist nicht mit deinem Discord-Account verknüpft.", ephemeral=True)
        return
    await interaction.response.send_message(f"Die Verknüpfung für {spieler_tag} wurde getrennt.", ephemeral=True)


if __name__ == "__main__":
    if not BOT_TOKEN or not ADMIN_TOKEN or not SERVER_ID or not FEED_CHANNEL_ID:
        raise SystemExit("Candidate Discord configuration is incomplete; no Discord connection started.")
    bot.run(BOT_TOKEN, log_handler=None)
