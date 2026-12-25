---
name: verify
description: Check an oura-mcp change end to end before calling it done. Use after any change to src/, scripts/, the Dockerfile or the fly configs, and before merging into a batch branch.
---

# Verify an oura-mcp change

Tests passing isn't the same as the change working. Run the checks, then use the change on a local server the way Claude or FitSync would.

One codebase serves two Fly apps: `oura-mcp-jesse` (`fly.toml`) and `oura-mcp-amanda` (`fly.amanda.toml`). They run the same image with the same settings and differ only in their secrets, so a check on one local server covers both. If a change makes them differ, check both.

Never use production, real data or real credentials for this. Don't read `.env`, don't run `npm run deploy`, `npm run deploy:amanda`, `scripts/healthcheck.sh` or `fly`, and don't call the deployed URLs. The steps below need none of these.

## 1. Run the checks

```sh
scripts/check.sh --fast   # build and unit tests, a few seconds; use while you iterate
scripts/check.sh          # adds the smoke test of the built server; run once at the end
```

The smoke test (`scripts/smoke.mjs`) starts the built server with made-up credentials and checks `/health`, that a missing or wrong token gets 401, that a wrong secret path gets 404, and that the server lists exactly 35 tools, all read-only. If you add or remove an Oura tool on purpose, update `OURA_TOOLS` in `scripts/smoke.mjs` and `EXPECT_TOOLS` in `scripts/healthcheck.sh`.

## 2. Test the behavior that changed

- **Tool or resource behavior** (query parameters, pagination, field selection, response shape): add or extend a test in `src/__tests__/oura_provider.test.ts`. It mocks `fetch`, so you can feed in an Oura response and check exactly what the tool sends and returns. Include one failure case, such as Oura answering 401 or 429.
- **Auth, routing or the HTTP server**: add a case to `src/__tests__/http_server.test.ts` or `remote_auth.test.ts`, and extend `scripts/smoke.mjs` when the change is about what a deployment exposes.

## 3. Use it on a local server

Start the built server with made-up credentials from an empty folder, so `dotenv` can't pick up a real `.env`:

```sh
npm run build
repo=$PWD; tmp=$(mktemp -d); (cd "$tmp" && PORT=3497 COMMIT_SHA=local \
  OURA_PERSONAL_ACCESS_TOKEN=fake MCP_AUTH_TOKEN=local-bearer-token-at-least-32-chars \
  MCP_SECRET_PATH=local-secret-path-at-least-32-chars-long node "$repo/build/server.js")
```

If the port is taken (other apps run dev servers on the Macs), pick another. Run it in the background and stop it when you're done. Then:

1. `curl -s localhost:3497/health` should report `"version":"local"`.
2. List tools through both doors: `POST /mcp` with `Authorization: Bearer local-bearer-token-at-least-32-chars`, and `POST /local-secret-path-at-least-32-chars-long/mcp` with no header. The MCP SDK client in `scripts/smoke.mjs` shows how.
3. Call the tool you changed. With the fake Oura token, Oura answers 401, so check that the error reaches the caller cleanly and the server keeps serving.

## 4. Steps only Jesse can do

These need real Oura data or the deployed apps. List them under "Not tested" in your report, and say which ones the change needs.

- A real-data check: `node test.js <tool> <date>` with his own token, or asking Claude through his connector after he deploys.
- After a deploy, the deploy script checks that `/health` reports the shipped commit, and `scripts/healthcheck.sh` compares what's running with the repo.
- For anything Amanda sees, her connector after he deploys her app.

## 5. Report

End with three short lists:

- **Ran:** each command and its summary line, such as `check.sh: build passed; unit tests passed; smoke test passed`.
- **Checked by hand:** what you did on the local server.
- **Not tested:** every step above you skipped and why, including the steps only Jesse can do.
