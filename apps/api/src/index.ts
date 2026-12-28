import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db/index.js';
import { storage } from './lib/storage.js';

async function main() {
  await storage.ensureBuckets();
  const app = createApp();
  const server = app.listen(config.PORT, () => {
    console.log(`Ann Pagar Ayu API listening on http://localhost:${config.PORT}`);
  });

  const shutdown = async () => {
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start API:', err);
  process.exit(1);
});
