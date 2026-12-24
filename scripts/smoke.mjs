#!/usr/bin/env node
// Starts the built HTTP server (build/server.js) and checks what it exposes. Jesse's and Amanda's Fly apps
// run the same image with the same settings and differ only in their secrets, so one run covers both.
// Uses made-up credentials and never calls Oura: it only asks for /health and the tool list.
//   node scripts/smoke.mjs        (run npm run build first; scripts/check.sh does both)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const serverJs = join(repo, 'build', 'server.js');
const OURA_TOOLS = 35;

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function waitForHealth(base, child) {
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) throw new Error(`server exited with code ${child.exitCode}`);
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not answer /health within 5 seconds');
}

async function listTools(url, headers = {}) {
  const client = new Client({ name: 'smoke', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } });
  await client.connect(transport);
  try {
    return (await client.listTools()).tools;
  } finally {
    await client.close();
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function check() {
  const port = await freePort();
  const token = 'smoke-bearer-'.padEnd(40, 'x');
  const secretPath = 'smoke-path-'.padEnd(40, 'y');
  const base = `http://127.0.0.1:${port}`;
  // Run from an empty folder so dotenv finds no .env and nothing real leaks in.
  const cwd = mkdtempSync(join(tmpdir(), 'oura-smoke-'));
  const child = spawn(process.execPath, [serverJs], {
    cwd,
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      COMMIT_SHA: 'smoke',
      OURA_PERSONAL_ACCESS_TOKEN: 'smoke-not-a-real-token',
      MCP_AUTH_TOKEN: token,
      MCP_SECRET_PATH: secretPath,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));

  try {
    const health = await waitForHealth(base, child);
    expect(health.ok === true && health.version === 'smoke', `/health returned ${JSON.stringify(health)}`);

    const noToken = await fetch(`${base}/mcp`, { method: 'POST' });
    expect(noToken.status === 401, `POST /mcp without a token returned ${noToken.status}, not 401`);
    const wrongToken = await fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${'z'.repeat(40)}` } });
    expect(wrongToken.status === 401, `POST /mcp with a wrong token returned ${wrongToken.status}, not 401`);
    const wrongPath = await fetch(`${base}/${'q'.repeat(40)}/mcp`, { method: 'POST' });
    expect(wrongPath.status === 404, `a wrong secret path returned ${wrongPath.status}, not 404`);

    const tools = await listTools(`${base}/mcp`, { Authorization: `Bearer ${token}` });
    expect(tools.length === OURA_TOOLS, `expected ${OURA_TOOLS} tools, got ${tools.length}`);
    const writable = tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name);
    expect(writable.length === 0, `tools not marked read-only: ${writable.join(', ')}`);

    const viaPath = await listTools(`${base}/${secretPath}/mcp`);
    expect(viaPath.length === tools.length, 'the secret-path URL lists different tools from the bearer URL');

    return `${tools.length} read-only Oura tools through both the bearer token and the secret path`;
  } catch (err) {
    throw new Error(`${err.message}${stderr ? `\nserver stderr:\n${stderr}` : ''}`);
  } finally {
    child.kill();
    rmSync(cwd, { recursive: true, force: true });
  }
}

try {
  console.log(await check());
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
