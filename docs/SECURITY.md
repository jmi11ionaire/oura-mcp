# oura-mcp threat model

One page on what oura-mcp holds, who can reach it, what would hurt, and what we accept. Read it before changing auth, secrets, the tool list, the FitSync inbox tool or either Fly config. Each claim names the file it comes from.

## What it holds

The server stores nothing. It holds credentials and passes health data through.

- **Oura access**, one per deployment: a personal access token as the Fly secret `OURA_PERSONAL_ACCESS_TOKEN`. It reads that person's whole Oura history: sleep, heart rate, SpO2, stress, workouts, tags and profile (`src/provider/oura_provider.ts`).
- **MCP credentials**, one pair per deployment: `MCP_AUTH_TOKEN` (bearer, at least 32 characters) and `MCP_SECRET_PATH` (32–160 URL-safe characters). The server refuses to start without both (`src/remote_auth.ts`).
- **Jesse's local `.env`** with his own tokens, for `node test.js` and `scripts/healthcheck.sh` (`.env.example`).

Two Fly apps run the same image: `oura-mcp-jesse` (`fly.toml`) and `oura-mcp-amanda` (`fly.amanda.toml`). Each has its own three secrets; none are shared.

## Who can reach it

| Who | How | What they can do |
| --- | --- | --- |
| Jesse's and Amanda's Claude | The secret-path URL `/<MCP_SECRET_PATH>/mcp`, no header | Every read-only Oura tool and resource for that person. On Jesse's app, also `bank_inbox_entry` (`src/http_server.ts`). |
| FitSync | `POST /mcp` with the bearer token | The same as above. |
| Anyone on the internet | The public Fly URL | `GET /health`, which shows the deployed commit. Everything else is 401 or 404. Tokens are compared in constant time. There is no rate limit (`src/http_server.ts`, `src/remote_auth.ts`). |
| Jesse as operator | Fly credentials, `.env` | Everything, including Amanda's Oura data through her app's secrets. |
| Third parties | Outbound calls | Oura's API (`api.ouraring.com`) with the deployment's token. On Jesse's app, the FitSync Apps Script inbox (`script.google.com`), which gets the food text, date and entry ID that Claude sends (`src/provider/fitsync_inbox.ts`). |
| Coding agents | This public repo | Code only. No `.env`, Fly credentials or deployed URLs (`.claude/skills/verify/SKILL.md`). |

Oura tools are read-only and marked `readOnlyHint` (checked by `scripts/smoke.mjs`). The only tool that writes anywhere is `bank_inbox_entry`, and it is registered only when `FITSYNC_INBOX_ENABLED=1`, which `fly.amanda.toml` sets to `0` so Amanda's app can't reach Jesse's Sheet. The local stdio server (`src/index.ts`) always registers it, so keep `build/index.js` to Jesse's own machine.

The container runs as the unprivileged `node` user with no volume (`Dockerfile`). A nightly CI job runs `npm audit` on production dependencies (`.github/workflows/deps-watch.yml`).

## What matters most

1. **Someone else reading a person's health data.** Anyone with a secret-path URL or bearer token reads that person's full Oura history until the secret is rotated. The URL is the credential, so wherever it's pasted matters.
2. **Amanda's data reaching Jesse's Sheet, or the reverse.** Guarded by separate Fly apps with separate secrets and by `FITSYNC_INBOX_ENABLED`, both checked by `scripts/smoke.mjs`.
3. **The leftover inbox tool.** `bank_inbox_entry` posts to an Apps Script URL that is in this public repo, with no token. Jesse no longer uses that inbox (see "Accepted risks").
4. **A leaked Oura token.** It reads everything Oura holds for that person and doesn't expire on its own.

## Accepted risks

Jesse confirmed these on 2026-12-24.

- Each secret-path URL lives only in that person's Claude connector settings and Jesse's password manager. There is no rotation schedule; a URL is rotated only if it leaks.
- Amanda accepts that Jesse, as the Fly operator, can read her Oura data through her app's secrets.
- Both apps keep their legacy personal access tokens until Oura stops accepting them, then move to OAuth. `src/index.ts` already supports OAuth for the local server.
- Jesse no longer uses the FitSync Apps Script inbox. `bank_inbox_entry` is a leftover from that setup, still registered on `oura-mcp-jesse`, and still posts to that endpoint.

## Open questions

- Remove `bank_inbox_entry`, `src/provider/fitsync_inbox.ts` and `FITSYNC_INBOX_ENABLED`, since the inbox is no longer used. Until then, the Apps Script URL stays in this public repo and the tool sends no token.
