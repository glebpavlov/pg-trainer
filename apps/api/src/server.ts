import { config } from './config.js';
import { appPool } from './db.js';
import { runMigrations } from './migrate.js';
import { buildApp } from './app.js';
import { startWorker, stopWorker } from './generator/worker.js';
import { closeSandboxPools, dropOrphanSandboxes } from './sandbox.js';

async function main(): Promise<void> {
  await runMigrations();
  await dropOrphanSandboxes();

  const app = await buildApp();
  await app.listen({ port: config.port, host: '127.0.0.1' });
  startWorker();
  console.log(`[api] listening on http://127.0.0.1:${config.port}`);

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`[api] ${signal} received, shutting down`);
    await stopWorker(1000);
    try {
      await app.close();
    } catch (error) {
      console.error('[api] close error:', error instanceof Error ? error.message : error);
    }
    await Promise.allSettled([appPool.end(), closeSandboxPools()]);
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[api] failed to start:', error);
  process.exit(1);
});
