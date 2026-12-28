import {
  CMS_SECTION_KEYS,
  CMS_SECTION_SCHEMAS,
  type CmsContactContent,
  cmsContactContentSchema,
  type CmsLandingContent,
  type CmsSectionKey,
  DEFAULT_CMS_CONTENT,
} from '@ann/shared';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { cmsSections, users } from '../db/schema.js';
import { HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { saveUploadedImage, singleImageUpload } from '../middleware/upload.js';

export const publicCmsRouter = Router();
export const adminCmsRouter = Router();

interface CmsSectionMeta {
  updatedAt: string | null;
  updatedByName: string | null;
  isDefault: boolean;
}

async function loadMergedCmsSections(): Promise<{
  sections: CmsLandingContent;
  meta: Record<CmsSectionKey, CmsSectionMeta>;
  updatedAt: string | null;
}> {
  const rows = await db
    .select({
      sectionKey: cmsSections.sectionKey,
      content: cmsSections.content,
      updatedAt: cmsSections.updatedAt,
      updatedByName: users.name,
    })
    .from(cmsSections)
    .leftJoin(users, eq(cmsSections.updatedBy, users.id));

  const rowMap = new Map(rows.map((row) => [row.sectionKey, row]));

  const sections: Record<string, unknown> = {};
  const meta: Record<string, CmsSectionMeta> = {};
  let latestMs: number | null = null;

  for (const key of CMS_SECTION_KEYS) {
    const row = rowMap.get(key);
    if (!row) {
      sections[key] = DEFAULT_CMS_CONTENT[key];
      meta[key] = { updatedAt: null, updatedByName: null, isDefault: true };
      continue;
    }

    const parsed = CMS_SECTION_SCHEMAS[key].safeParse(row.content);
    if (parsed.success) {
      sections[key] = parsed.data;
      const iso = row.updatedAt.toISOString();
      meta[key] = {
        updatedAt: iso,
        updatedByName: row.updatedByName ?? null,
        isDefault: false,
      };
      const ms = row.updatedAt.getTime();
      if (latestMs === null || ms > latestMs) {
        latestMs = ms;
      }
    } else {
      sections[key] = DEFAULT_CMS_CONTENT[key];
      meta[key] = {
        updatedAt: row.updatedAt.toISOString(),
        updatedByName: row.updatedByName ?? null,
        isDefault: true,
      };
    }
  }

  return {
    sections: sections as CmsLandingContent,
    meta: meta as Record<CmsSectionKey, CmsSectionMeta>,
    updatedAt: latestMs !== null ? new Date(latestMs).toISOString() : null,
  };
}

function parseSectionKey(raw: string | undefined): CmsSectionKey {
  if (!raw || !(CMS_SECTION_KEYS as readonly string[]).includes(raw)) {
    throw new HttpError(400, `Invalid CMS section key "${raw ?? ''}"`);
  }
  return raw as CmsSectionKey;
}

export async function loadPublicCmsContact(): Promise<CmsContactContent> {
  const [row] = await db
    .select({ content: cmsSections.content })
    .from(cmsSections)
    .where(eq(cmsSections.sectionKey, 'contact'))
    .limit(1);

  if (!row) {
    return DEFAULT_CMS_CONTENT.contact;
  }

  const parsed = cmsContactContentSchema.safeParse(row.content);
  return parsed.success ? parsed.data : DEFAULT_CMS_CONTENT.contact;
}

publicCmsRouter.get('/landing', async (_req, res) => {
  const { sections, updatedAt } = await loadMergedCmsSections();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ sections, updatedAt });
});

adminCmsRouter.use(requireAuth, requireRole('admin'));

adminCmsRouter.get('/', async (_req, res) => {
  const data = await loadMergedCmsSections();
  res.json(data);
});

adminCmsRouter.post('/upload', singleImageUpload('image'), async (req, res) => {
  if (!req.file) {
    throw new HttpError(400, 'Image file is required');
  }
  const saved = await saveUploadedImage('cms', req.file);
  res.status(201).json(saved);
});

adminCmsRouter.put('/:sectionKey', async (req, res) => {
  const sectionKey = parseSectionKey(req.params.sectionKey);
  const rawPayload =
    req.body && typeof req.body === 'object' && 'content' in req.body
      ? (req.body as { content: unknown }).content
      : req.body;

  const content = CMS_SECTION_SCHEMAS[sectionKey].parse(rawPayload);
  const now = new Date();

  const [saved] = await db
    .insert(cmsSections)
    .values({
      sectionKey,
      content,
      updatedBy: req.user!.sub,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: cmsSections.sectionKey,
      set: {
        content,
        updatedBy: req.user!.sub,
        updatedAt: now,
      },
    })
    .returning();

  res.json({
    sectionKey,
    content: saved.content,
    updatedAt: saved.updatedAt.toISOString(),
  });
});
