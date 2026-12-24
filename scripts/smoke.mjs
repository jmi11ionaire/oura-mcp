#!/usr/bin/env node
// Starts the built HTTP server (build/server.js) twice, once as Jesse's Fly app and once as Amanda's,
// and checks what each one exposes. Uses made-up credentials and never calls Oura or the FitSync inbox:
// it only asks for /health and the tool list.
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

// The same FITSYNC_INBOX_ENABLED values as fly.toml and fly.amanda.toml.
const deployments = [
  { name: 'jesse', inbox: '1' },
  { name: 'amanda', inbox: '0' },
];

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

async function check({ name, inbox }) {
  const port = await freePort();
  const token = `smoke-bearer-${name}-`.padEnd(40, 'x');
  const secretPath = `smoke-path-${name}-`.padEnd(40, 'y');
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
      FITSYNC_INBOX_ENABLED: inbox,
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
    const names = tools.map((t) => t.name);
    const oura = tools.filter((t) => t.name !== 'bank_inbox_entry');
    expect(oura.length === OURA_TOOLS, `expected ${OURA_TOOLS} Oura tools, got ${oura.length}`);
    const writable = oura.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name);
    expect(writable.length === 0, `Oura tools not marked read-only: ${writable.join(', ')}`);
    const hasInbox = names.includes('bank_inbox_entry');
    expect(hasInbox === (inbox === '1'), `bank_inbox_entry is ${hasInbox ? 'present' : 'missing'} on ${name}'s server`);

    const viaPath = await listTools(`${base}/${secretPath}/mcp`);
    expect(viaPath.length === tools.length, 'the secret-path URL lists different tools from the bearer URL');

    return `${name}: ${oura.length} read-only Oura tools, bank_inbox_entry ${hasInbox ? 'on' : 'off'}`;
  } catch (err) {
    throw new Error(`${name}: ${err.message}${stderr ? `\nserver stderr:\n${stderr}` : ''}`);
  } finally {
    child.kill();
    rmSync(cwd, { recursive: true, force: true });
  }
}

try {
  for (const d of deployments) console.log(await check(d));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
