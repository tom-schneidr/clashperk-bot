# Kreuzritter fork: goal and operating constraints

## Purpose

Maintain a separate, self-hosted Kreuzritter adaptation of the MIT-licensed ClashPerk Discord bot. This fork is a candidate project only. It must not replace, modify, deploy into, or share a running process with the existing Kreuzritter bot or its production Discord server.

The intended product combines the useful ClashPerk bot/dashboard workflows with Kreuzritter-specific family tracking:

- Track every configured clan in the Kreuzritter family.
- Identify a transfer between family clans as one internal transfer, never as a false family join plus leave.
- Keep internal transfers as a configurable feed type; show them during testing and allow hiding them later.
- Make genuine family joins and leaves visually prominent.
- Store a durable family membership history.
- Support a private restricted-player list with comments, visible only to approved high-ranking Discord roles/permissions, and make a later family rejoin visibly notable.
- Keep departure notes private; ordinary server members see only the appropriate public event card.

## Deployment boundary

- Test Discord destination: Tom Pro Discord Dev only.
- Never connect the candidate to the Kreuzritter production Discord server while testing.
- Never reuse the running production bot token in a second process.
- Keep candidate source, database, config, logs, and service identity separate from `/workspace/kr` and `/workspace/coc`.
- Do not add a VM service or change VM packages, systemd, Caddy, firewall, timers, or production data as part of local development.
- Any eventual VM deployment needs its own isolated service and data directory, a concrete rollback, and the required workflow approval/gates.

## VM cost and runtime constraints (read-only verified 2026-12-09)

The current VM has Python 3.12.3, Node 18.19.1, SQLite available through Python, Caddy/systemd, 11 GiB RAM (about 9.5 GiB available during the check), and 159 GiB disk free. Docker is not installed. The upstream Compose file points at ClashPerk's private ECR image, requires an external Docker network, and gives the bot a 16 GiB memory limit. Therefore it is not a deployable recipe for this VM.

Target the existing free VM stack where feasible: Python 3.12, SQLite, systemd, and existing Caddy. Do not add paid APIs, hosted databases, analytics, Patreon dependencies, object storage, or a container platform. Supercell's official Clash of Clans API remains an external read-only game-data source. Use only separately configured candidate credentials; never print or copy production secrets.

## Upstream findings

- Upstream repository: `https://github.com/clashperk/clashperk-bot`, cloned at commit `e1723f1` on 2026-12-09.
- Upstream `LICENSE` is MIT, copyright 2024 ClashPerk. Preserve it and the required notices for reused source.
- The bot source contains command families for activity, auto-roles, categories, config, CWL, export, flags, giveaways, history, leaderboards, legend, account links, reminders, rosters, search, setup, summary, tickets, and utilities.
- The browser dashboard is not present in the bot repository. Search-index and org-page results mention `clashperk-client` and `service-backend`, but unauthenticated GitHub API and `git ls-remote` checks for those exact repositories returned 404/repository-not-found. Their source and license could not be verified, so they are not included in this fork and their code must not be reused unless access and a compatible license are confirmed.
- Upstream bot currently relies on MongoDB, ClickHouse, Redis, internal ClashPerk APIs, image-generation APIs, and integrations that are not available to a standalone fork. These need replacement, removal, or a clear disabled state before the candidate can run independently. The upstream also requires Node.js >=22, while the current VM inventory showed Node.js 18; a full upstream deployment would therefore require a runtime upgrade, which is outside the lightweight existing VM stack.
- The `locales` submodule points to a public repository with no declared license. Do not copy its translation files unless the licensing state is resolved. The default `npm run build` compiles TypeScript successfully but its postbuild locale exporter fails because the submodule content is absent. The isolated typecheck and alias-resolution commands pass.

## Feature parity checklist

### Discord server management

- Server overview, multi-clan management, categories, account links, rosters, reminders, clan logs, server logs, buttons, auto-roles, flags, giveaways, tickets, and server settings.
- Current war overview and capital-raid summaries have local API storage and dashboard rendering, including raid-member attacks and capital gold. Live API polling is not yet credential-verified. War/CWL logs, attack notifications, raid-history graphics, Clan Games, game events, and setup diagnostics remain incomplete.

### Player, clan, and account tools

- Player and clan search/profile pages.
- Progress, upgrade planner, wars, Legend League, ranked attacks, history, activity, donations, Clan Capital, and exports.
- Linked player/clan accounts and profile links.

### Personal dashboard and discovery

- Account list, cross-account tasks, wars, events, global leaderboards, live Legend rankings, and season recaps.

### Kreuzritter-specific behavior

- Family-wide join/leave and internal-transfer classifier, durable history, configurable internal-transfer visibility, restricted-player flag plus private comment, permission-checked comment access, rejoin alerts, German-first UI and Discord cards.

Every feature above remains incomplete until implemented in the candidate, runnable without ClashPerk private services, and verified with browser/Discord behavior in the private test server.

## Local candidate progress (2026-12-09)

The separate `selfhosted/` runtime now provides a standard-library Python API
and an isolated SQLite schema for clan configuration, current membership,
family events, settings, and restricted-player comments. A complete family
snapshot is required before membership transitions are committed; a transfer
is stored as one `switch` event; a return after a recorded family departure is
stored as `return`. The internal-switch setting filters the public feed without
deleting history. Public feed responses expose only a restricted marker on a
return card, never its comment.

`selfhosted/collector.py` reads every configured clan roster from the official
Clash of Clans API and submits one complete snapshot. It exits without submitting
if any source request fails. One-minute systemd unit templates are included but
have not been installed. `activity_collector.py` independently fetches current
war and capital-raid-season responses every five minutes. A failed endpoint is
recorded per clan without overwriting the last successful response. The dashboard
reads clan/settings/feed and activity state from this API, supports clan
registration and the internal-switch setting, and has a
private restricted-player management screen behind a candidate-only bearer
token. This is a local admin gate, not the required Discord role authorization.
The dashboard also has local-player search/profile endpoints backed only by
the stored family roster and event history; it does not invent missing stats.
Configuration pages now persist module entries in SQLite with create, edit,
pause, and delete actions. They are explicitly configuration-only until the
related Discord or game-data workflows exist. SQLite connections are closed
after each request.
Account linking is implemented without OAuth infrastructure: members can link
their own currently observed family-clan tags through private Discord slash
commands, and can unlink only their own tags. A tag can be linked to one Discord
user at a time. The admin dashboard can inspect the link list behind its local
admin gate.

`selfhosted/discord_bot.py` adds a separate Discord connector using `discord.py`.
It is configured for one guild and one feed channel, starts with a no-backfill
cursor, then publishes new family events every minute. It includes private slash
commands to set or clear restricted entries and an ephemeral note button;
authorization checks server administrator/management permissions or configured
leadership role IDs. It is not connected to a Discord application/token and has
not posted to any server.

Manual smoke checks with disposable test tags and a temporary database verified:

- first complete snapshot becomes a baseline without generating false joins;
- a cross-clan transfer yields exactly one `switch` event;
- a partial snapshot is rejected with HTTP 409 and leaves event history intact;
- a restricted return is marked in the public feed while the private comment is
  absent there and available only from the authorized private endpoint.
- player lookup/profile and module configuration CRUD work against an isolated
  temporary SQLite database and remove their connections cleanly.
- account-link API checks family membership, prevents duplicate ownership, and
  permits unlinking only for the matching Discord user.
- the Vite dashboard production build and Python syntax compile succeed.
- a simulated collector API check rejects repeated empty clan entries, accepts
  a valid baseline and snapshots larger than 64 KB, returns HTTP 413 for
  oversized requests, and stores war/raid data without a live account token.
- a failed war endpoint preserves its last successful payload while recording
  the new error; browser verification shows the cached war as stale and keeps
  the capital-raid summary visible alongside the warning.

Still incomplete: Discord OAuth for dashboard access, live Clash of Clans API
credential/data verification, most ClashPerk dashboard
modules and their backing workflows, and verification in Tom Pro Discord Dev.
No VM service, production server, current bot, or Discord message was changed.
