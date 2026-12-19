import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createBridgeServer } from './bridgeServer';
import type { BridgeConfigFile } from './protocol';

function loadConfig(): BridgeConfigFile {
  const customPath = process.env.ENGINEXQ_CONFIG;
  const defaultPath = resolve(process.cwd(), 'server/engines.json');
  const fallbackExamplePath = resolve(process.cwd(), 'server/engines.example.json');

  const configPath = customPath
    ? resolve(customPath)
    : existsSync(defaultPath)
      ? defaultPath
      : fallbackExamplePath;

  if (!existsSync(configPath)) {
    throw new Error(`Engine bridge config not found at ${configPath}`);
  }

  const raw = readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as BridgeConfigFile;
  console.log(`[EngineXQ Bridge] Loaded config from ${configPath}`);
  return {
    host: process.env.HOST || parsed.host || '127.0.0.1',
    port: process.env.PORT ? Number(process.env.PORT) : (parsed.port ?? 9090),
    engines: Array.isArray(parsed.engines) ? parsed.engines : [],
  };
}

async function main() {
  const config = loadConfig();
  const server = await createBridgeServer(config);
  console.log(`[EngineXQ Bridge] Listening on ${server.url}`);
  console.log(
    `[EngineXQ Bridge] Configured engines (${config.engines.length}): ${
      config.engines.map((e) => `${e.id} (${e.protocol.toUpperCase()})`).join(', ') || 'none'
    }`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      process.exit(signal === 'SIGINT' ? 130 : 143);
    }
    shuttingDown = true;
    console.log('\n[EngineXQ Bridge] Shutting down...');
    const forceExit = setTimeout(() => process.exit(1), 3000);
    forceExit.unref();
    try {
      await server.close();
    } finally {
      clearTimeout(forceExit);
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[EngineXQ Bridge] Fatal error:', err);
  process.exit(1);
});
