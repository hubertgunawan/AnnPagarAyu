import { createRequire } from 'node:module';
import { db, pool } from './index.js';
import * as schema from './schema.js';

// drizzle-kit CLI injects CJS require() under Node 26 ESM packages; load its API via createRequire.
const require = createRequire(import.meta.url);
const { pushSchema } = require('drizzle-kit/api') as typeof import('drizzle-kit/api');

async function push() {
  // drizzle-kit/api types PgDatabase with an empty schema record; cast db for typecheck.
  const result = await pushSchema(schema, db as unknown as Parameters<typeof pushSchema>[1]);
  if (result.hasDataLoss && !process.argv.includes('--force')) {
    console.error('Aborted: schema push would cause data loss.');
    for (const warning of result.warnings) console.error(`  - ${warning}`);
    console.error('Re-run with --force if intentional.');
    process.exitCode = 1;
    return;
  }

  console.log(`Applying ${result.statementsToExecute.length} schema statement(s)...`);
  await result.apply();
  console.log('Schema push complete.');
}

push()
  .catch((err) => {
    console.error('Schema push failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
