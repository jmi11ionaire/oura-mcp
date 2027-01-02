# oura-mcp threat model

One page on what oura-mcp holds, who can reach it, what would hurt, and what we accept. Read it before changing auth, secrets, the tool list or either Fly config. Each claim names the file it comes from.

## What it holds

The server stores nothing. It holds credentials and passes health data through.

- **Oura access**, one per deployment: a personal access token as the Fly secret `OURA_PERSONAL_ACCESS_TOKEN`. It reads that person's whole Oura history: sleep, heart rate, SpO2, stress, workouts, tags and profile (`src/provider/oura_provider.ts`).
- **MCP credentials**, one pair per deployment: `MCP_AUTH_TOKEN` (bearer, at least 32 characters) and `MCP_SECRET_PATH` (32–160 URL-safe characters). The server refuses to start without both (`src/remote_auth.ts`).
- **Jesse's local `.env`** with his own tokens, for `node test.js` and `scripts/healthcheck.sh` (`.env.example`).

Two Fly apps run the same image with the same settings: `oura-mcp-jesse` (`fly.toml`) and `oura-mcp-amanda` (`fly.amanda.toml`). Each has its own three secrets; none are shared.

## Who can reach it

| Who | How | What they can do |
| --- | --- | --- |
| Jesse's and Amanda's Claude | The secret-path URL `/<MCP_SECRET_PATH>/mcp`, no header | Every read-only Oura tool and resource for that person (`src/http_server.ts`). |
| FitSync | `POST /mcp` with the bearer token | The same as above. |
| Anyone on the internet | The public Fly URL | `GET /health`, which shows the deployed commit. Everything else is 401 or 404. Tokens are compared in constant time. There is no rate limit (`src/http_server.ts`, `src/remote_auth.ts`). |
| Jesse as operator | Fly credentials, `.env` | Everything, including Amanda's Oura data through her app's secrets. |
| Third parties | Outbound calls | Oura's API (`api.ouraring.com`) with the deployment's token. Nothing else (`src/provider/oura_connection.ts`). |
| Coding agents | This public repo | Code only. No `.env`, Fly credentials or deployed URLs (`.claude/skills/verify/SKILL.md`). |

Every tool is a read-only Oura tool marked `readOnlyHint`; nothing the server exposes writes anywhere (checked by `scripts/smoke.mjs`).

The container runs as the unprivileged `node` user with no volume (`Dockerfile`). A weekly CI job (Mondays) runs `npm audit` on production dependencies (`.github/workflows/deps-watch.yml`).

## What matters most

1. **Someone else reading a person's health data.** Anyone with a secret-path URL or bearer token reads that person's full Oura history until the secret is rotated. The URL is the credential, so wherever it's pasted matters.
2. **One person's data reaching the other.** Guarded by separate Fly apps, each holding only its own person's Oura token and MCP secrets.
3. **A leaked Oura token.** It reads everything Oura holds for that person and doesn't expire on its own.

## Accepted risks

Jesse confirmed these on 2026-12-24.

- Each secret-path URL lives only in that person's Claude connector settings and Jesse's password manager. There is no rotation schedule; a URL is rotated only if it leaks.
- Amanda accepts that Jesse, as the Fly operator, can read her Oura data through her app's secrets.
- Both apps keep their legacy personal access tokens until Oura stops accepting them, then move to OAuth. `src/index.ts` already supports OAuth for the local server.
