import { CMS_SECTION_KEYS, DEFAULT_CMS_CONTENT } from '@ann/shared';
import { db, pool } from './index.js';
import { cmsSections, users } from './schema.js';
import { hashPassword } from '../lib/password.js';
import { storage } from '../lib/storage.js';

async function seed() {
  await storage.ensureBuckets();

  const adminPasswordHash = await hashPassword('admin123');
  const inserted = await db
    .insert(users)
    .values({
      name: 'Administrator',
      username: 'admin',
      passwordHash: adminPasswordHash,
      role: 'admin',
      isActive: true,
    })
    .onConflictDoNothing({ target: users.username })
    .returning({ id: users.id, username: users.username });

  if (inserted.length > 0) {
    console.log(`Seeded default admin user: ${inserted[0].username} (password: admin123)`);
  } else {
    console.log('Default admin user already exists; skipped.');
  }

  let seededCms = 0;
  for (const sectionKey of CMS_SECTION_KEYS) {
    const res = await db
      .insert(cmsSections)
      .values({
        sectionKey,
        content: DEFAULT_CMS_CONTENT[sectionKey],
      })
      .onConflictDoNothing({ target: cmsSections.sectionKey })
      .returning({ sectionKey: cmsSections.sectionKey });
    if (res.length > 0) seededCms += 1;
  }

  if (seededCms > 0) {
    console.log(`Seeded ${seededCms} default CMS section(s).`);
  } else {
    console.log('All CMS sections already exist; skipped.');
  }
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
