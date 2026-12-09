# Self-hosted candidate service

This isolated service uses Python's standard library and SQLite. It does not
need Docker, MongoDB, Redis, ClickHouse, a paid API, or an always-running Node
process. The React dashboard is a static build; Node is only needed when building
that asset bundle.

## Local development

From the repository root, start the API in PowerShell:

```powershell
$env:KR_CANDIDATE_DB = Join-Path $env:TEMP 'kr-candidate-dev.sqlite3'
$env:KR_CANDIDATE_ADMIN_TOKEN = 'set-a-local-development-key'
python selfhosted/app.py
```

In another terminal, run the dashboard:

```powershell
cd dashboard
npm install
npm run dev
```

The dashboard is served on `http://127.0.0.1:5173`; its `/api` calls are proxied
to the Python service on `127.0.0.1:8765`. The API binds to loopback by default.
Do not expose it through a public reverse proxy until proper Discord OAuth or
equivalent user authentication and role checks are implemented.

## Current API surface

- `GET /api/health`, `GET /api/bootstrap`, `GET /api/activity`
- `GET /api/feed` with optional `kind`, `q`, and `limit`
- `GET /api/players?q=...` and `GET /api/players?tag=...` for saved family data
- `GET/POST/DELETE /api/links` for private dashboard reads and bot-mediated account linking
- `POST /api/collector/clan-activity` for complete, validated war and raid snapshots
- `POST /api/clans`, `PUT /api/clans`, `DELETE /api/clans?tag=...`
- `GET /api/restricted`, `POST /api/restricted`, `DELETE /api/restricted?tag=...`
- `PUT /api/settings` for the internal-transfer visibility setting
- `GET/POST/PUT/DELETE /api/modules` for persistent module configuration records

Writes and restricted-player reads require the bearer token configured as
`KR_CANDIDATE_ADMIN_TOKEN`. This single-owner local gate is only a development
boundary; it does not replace per-user Discord role checks. Restricted comments
must not be made available through public feed responses.

The database is created under `selfhosted/data/` by default and is ignored by
Git. Configure `KR_CANDIDATE_DB` to keep candidate data elsewhere. No production
data, clan tags, user IDs, bot tokens, or Discord messages are imported by this
service.

## Incomplete integration

The API and dashboard are a working foundation, not a complete ClashPerk clone.
Module records are saved in SQLite, but the corresponding Discord actions and
automations are not executed yet. Discord OAuth and most dashboard workflows
remain incomplete. The roster and war/raid collectors have only been exercised
with local fixture data; they have not been run against a live Clash of Clans
API token. The candidate has not been connected to the private test server or
any VM.

`collector.py` and isolated systemd unit examples are now included for one-minute
roster collection. They require a separate Clash of Clans API token and the local
candidate admin token. Each cycle reads all configured clans first and submits
only a complete snapshot; if any upstream clan request fails, it records no
membership changes. A separate five-minute `activity_collector.py` reads the
official current-war and capital-raid-season endpoints. It stores API failure
codes without erasing the last successful response. The dashboard displays
war attacks and raid-weekend member attacks/capital gold from the stored response.
Its unit and timer files
are templates and have not been installed on the VM. See `.env.example` for
variable names; never reuse production credentials.

`discord_bot.py` is an optional publisher using the MIT-licensed `discord.py`
package. It requires its own bot application/token and is bound to the configured
candidate server and feed channel. Its initial cursor skips existing history so
startup cannot flood the channel. It polls on a one-minute loop, includes a
Clash of Clans profile link, and returns private comments only in an ephemeral
response after checking Administrator/Manage Server permissions or configured
leadership role IDs. Slash commands to set or clear a restricted-player entry
use the same check. Members can privately link or unlink a current family-clan
player tag through `/account_verknuepfen` and `/account_trennen`; the backend
rejects tags outside the current family roster and prevents one player tag from
being claimed by multiple Discord users. This connector has only been syntax-
checked; it has not logged into Discord or sent messages.
