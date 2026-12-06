import { config as dotenvConfig } from 'dotenv';
import { remoteAuthConfig } from './remote_auth.js';
import { createHttpServer } from './http_server.js';

dotenvConfig();

const PORT = parseInt(process.env.PORT || '3000', 10);
const remoteAuth = remoteAuthConfig();

const config = {
  auth: {
    personalAccessToken: process.env.OURA_PERSONAL_ACCESS_TOKEN || '',
  },
  debug: process.env.OURA_DEBUG === 'true',
};

function validateConfig() {
  if (!config.auth.personalAccessToken) {
    throw new Error('OURA_PERSONAL_ACCESS_TOKEN must be provided');
  }
}

async function main() {
  validateConfig();

  const httpServer = createHttpServer({ remoteAuth, config });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.error(`🟢 Oura MCP server listening on http://0.0.0.0:${PORT}`);
    console.error(`   MCP endpoint: POST /mcp (Bearer auth)`);
    console.error('   Secret endpoint: configured for Claude connection');
    console.error(`   Health check: GET /health`);
  });
}

main().catch((error) => {
  console.error('Server error:', error);
  process.exit(1);
});
