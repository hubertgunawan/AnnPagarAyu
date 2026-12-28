import { z } from 'zod';
import {
  ANGPAO_TYPES,
  ASSET_STATUSES,
  ASSIGNMENT_STATUSES,
  BRIDESMAID_ATTENDANCE_STATUSES,
  CMS_SECTION_KEYS,
  type CmsSectionKey,
  EVENT_STATUSES,
  EVENT_TYPES,
  GUEST_TAGS,
  LAYOUT_CANVAS_SIZE,
  LAYOUT_ELEMENT_TYPES,
  PAYMENT_METHODS,
  PHOTO_STATUSES,
  PRICELIST_EVENT_TYPES,
  PURCHASE_TYPES,
  ROLES,
  TABLE_SHAPES,
} from './constants.js';

export const uuidSchema = z.string().uuid('Invalid identifier');

const nonNegativeIdrSchema = z
  .number({ invalid_type_error: 'Amount must be a number' })
  .int('Amount must be a whole IDR integer')
  .min(0, 'Amount cannot be negative')
  .max(Number.MAX_SAFE_INTEGER, 'Amount is too large');

const positiveIdrSchema = z
  .number({ invalid_type_error: 'Amount must be a number' })
  .int('Amount must be a whole IDR integer')
  .min(1, 'Amount must be greater than 0')
  .max(Number.MAX_SAFE_INTEGER, 'Amount is too large');

const optionalTextSchema = (maxLen = 500) =>
  z.string().trim().max(maxLen).nullable().optional();

const isoDateTimeSchema = z
  .string()
  .datetime({ offset: true, message: 'Must be a valid ISO datetime string' });

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(64),
  password: z.string().min(1, 'Password is required').max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const authUserSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  username: z.string(),
  role: z.enum(ROLES),
  photoUrl: z.string().nullable(),
});

export type AuthUser = z.infer<typeof authUserSchema>;

// Users
const usernameSchema = z
  .string()
  .trim()
  .min(2, 'Username must be at least 2 characters')
  .max(64, 'Username is too long')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Username may only contain letters, numbers, dots, underscores, and hyphens');

export const createUserSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  username: usernameSchema,
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  role: z.enum(ROLES),
  isActive: z.boolean().optional(),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120).optional(),
  username: usernameSchema.optional(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128).optional(),
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

// Restaurants
export const createRestaurantSchema = z.object({
  name: z.string().trim().min(1, 'Restaurant name is required').max(160),
  address: optionalTextSchema(400),
  notes: optionalTextSchema(1000),
});

export type CreateRestaurantInput = z.infer<typeof createRestaurantSchema>;

export const updateRestaurantSchema = createRestaurantSchema.partial();
export type UpdateRestaurantInput = z.infer<typeof updateRestaurantSchema>;

// Events
export const createEventSchema = z.object({
  type: z.enum(EVENT_TYPES),
  name: z.string().trim().min(1, 'Event name is required').max(200),
  restaurantId: uuidSchema,
  eventAt: isoDateTimeSchema,
  price: nonNegativeIdrSchema,
  bridesmaidTotal: z.number().int().min(0, 'Must be 0 or more').max(200, 'Must be 200 or fewer'),
  status: z.enum(EVENT_STATUSES).optional().default('draft'),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = z.object({
  type: z.enum(EVENT_TYPES).optional(),
  name: z.string().trim().min(1, 'Event name is required').max(200).optional(),
  restaurantId: uuidSchema.optional(),
  eventAt: isoDateTimeSchema.optional(),
  price: nonNegativeIdrSchema.optional(),
  bridesmaidTotal: z.number().int().min(0).max(200).optional(),
  status: z.enum(EVENT_STATUSES).optional(),
});

export type UpdateEventInput = z.infer<typeof updateEventSchema>;

// Guests
export const createGuestSchema = z.object({
  name: z.string().trim().min(1, 'Guest name is required').max(160),
  totalPax: z.number().int().min(1, 'Total pax must be at least 1').max(100, 'Total pax cannot exceed 100'),
  phoneNumber: optionalTextSchema(40),
  tag: z.enum(GUEST_TAGS).optional().default('Regular'),
});

export type CreateGuestInput = z.infer<typeof createGuestSchema>;

export const updateGuestSchema = z.object({
  name: z.string().trim().min(1, 'Guest name is required').max(160).optional(),
  totalPax: z.number().int().min(1).max(100).optional(),
  arrivedPax: z.number().int().min(0).max(100).optional(),
  phoneNumber: optionalTextSchema(40),
  tag: z.enum(GUEST_TAGS).optional(),
});

export type UpdateGuestInput = z.infer<typeof updateGuestSchema>;

export const importGuestsSchema = z.union([
  z.object({ csv: z.string().min(1, 'CSV content is required') }),
  z.object({ guests: z.array(createGuestSchema).min(1, 'Provide at least one guest').max(1000) }),
]);

export type ImportGuestsInput = z.infer<typeof importGuestsSchema>;

// Payments
export const createPaymentSchema = z.object({
  eventId: uuidSchema,
  amount: positiveIdrSchema,
  paymentDate: isoDateTimeSchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  notes: optionalTextSchema(1000),
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export const updatePaymentSchema = z.object({
  amount: positiveIdrSchema.optional(),
  paymentDate: isoDateTimeSchema.optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  notes: optionalTextSchema(1000),
});

export type UpdatePaymentInput = z.infer<typeof updatePaymentSchema>;

// Purchases
export const createPurchaseSchema = z.object({
  type: z.enum(PURCHASE_TYPES),
  name: z.string().trim().min(1, 'Purchase name is required').max(200),
  amount: nonNegativeIdrSchema,
  quantity: z.number().int().min(1, 'Quantity must be at least 1').max(100000).optional().default(1),
  purchaseDate: isoDateTimeSchema.optional(),
  notes: optionalTextSchema(1000),
  createAsset: z.boolean().optional().default(false),
});

export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;

export const updatePurchaseSchema = z.object({
  type: z.enum(PURCHASE_TYPES).optional(),
  name: z.string().trim().min(1, 'Purchase name is required').max(200).optional(),
  amount: nonNegativeIdrSchema.optional(),
  quantity: z.number().int().min(1).max(100000).optional(),
  purchaseDate: isoDateTimeSchema.optional(),
  notes: optionalTextSchema(1000),
});

export type UpdatePurchaseInput = z.infer<typeof updatePurchaseSchema>;

// Assets
export const createAssetSchema = z.object({
  name: z.string().trim().min(1, 'Asset name is required').max(200),
  quantity: z.number().int().min(0, 'Quantity cannot be negative').max(100000),
  status: z.enum(ASSET_STATUSES).optional().default('available'),
  purchaseId: uuidSchema.nullable().optional(),
  notes: optionalTextSchema(1000),
});

export type CreateAssetInput = z.infer<typeof createAssetSchema>;

export const updateAssetSchema = z.object({
  name: z.string().trim().min(1, 'Asset name is required').max(200).optional(),
  quantity: z.number().int().min(0).max(100000).optional(),
  status: z.enum(ASSET_STATUSES).optional(),
  purchaseId: uuidSchema.nullable().optional(),
  notes: optionalTextSchema(1000),
});

export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;

// Bridesmaid assignments & bookings
export const createAssignmentSchema = z.object({
  userId: uuidSchema,
});

export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;

export const updateAssignmentSchema = z.object({
  status: z.enum(ASSIGNMENT_STATUSES).optional(),
  attendanceStatus: z.enum(BRIDESMAID_ATTENDANCE_STATUSES).nullable().optional(),
  cancelReason: optionalTextSchema(500),
});

export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;

// Freeform 2000 x 2000 layouts
export const initLayoutSchema = z.object({
  preload: z.boolean().optional().default(true),
  replace: z.boolean().optional().default(false),
});

export type InitLayoutInput = z.infer<typeof initLayoutSchema>;

export const layoutElementInputSchema = z.object({
  id: uuidSchema,
  parentTableId: uuidSchema.nullable().optional().default(null),
  type: z.enum(LAYOUT_ELEMENT_TYPES),
  label: z.string().trim().max(120).nullable().optional().default(null),
  shape: z.enum(TABLE_SHAPES).nullable().optional().default(null),
  chairNumber: z.number().int().min(1).max(200).nullable().optional().default(null),
  x: z.number().int().min(0).max(LAYOUT_CANVAS_SIZE),
  y: z.number().int().min(0).max(LAYOUT_CANVAS_SIZE),
  width: z.number().int().min(10).max(LAYOUT_CANVAS_SIZE),
  height: z.number().int().min(10).max(LAYOUT_CANVAS_SIZE),
  rotation: z.number().int().min(-360).max(360).optional().default(0),
  meta: z.record(z.unknown()).nullable().optional().default(null),
});

export type LayoutElementInput = z.infer<typeof layoutElementInputSchema>;

export const saveLayoutSchema = z.object({
  elements: z.array(layoutElementInputSchema).max(2000),
});

export type SaveLayoutInput = z.infer<typeof saveLayoutSchema>;

export const preAssignGuestSchema = z.object({
  guestId: uuidSchema,
  chairElementIds: z.array(uuidSchema).min(1, 'Select at least one chair').max(100),
});

export type PreAssignGuestInput = z.infer<typeof preAssignGuestSchema>;

// Phase 4 — Field Operations: walk-in, attendance check-in, photo status, seating, atomic move
export const walkInGuestSchema = z.object({
  name: z.string().trim().min(1, 'Guest name is required').max(160),
  totalPax: z.number().int().min(1, 'Total pax must be at least 1').max(100, 'Total pax cannot exceed 100'),
  phoneNumber: optionalTextSchema(40),
  tag: z.enum(GUEST_TAGS).optional().default('Regular'),
});

export type WalkInGuestInput = z.infer<typeof walkInGuestSchema>;

export const checkInGuestSchema = z
  .object({
    guestId: uuidSchema.optional(),
    qrCode: z.string().trim().min(1).max(200).optional(),
    arrivedPax: z.number().int().min(1, 'Arrived pax must be at least 1').max(100, 'Arrived pax cannot exceed 100'),
    angpaoType: z.enum(ANGPAO_TYPES),
    photoPending: z.boolean().optional().default(false),
    allowExceedTotalPax: z.boolean().optional().default(false),
  })
  .refine((v) => Boolean(v.guestId || v.qrCode), {
    message: 'Provide guestId or qrCode',
  });

export type CheckInGuestInput = z.infer<typeof checkInGuestSchema>;

export const updatePhotoStatusSchema = z.object({
  photoStatus: z.enum(PHOTO_STATUSES),
});

export type UpdatePhotoStatusInput = z.infer<typeof updatePhotoStatusSchema>;

export const seatGuestSchema = z.object({
  chairElementIds: z.array(uuidSchema).max(100).optional(),
});

export type SeatGuestInput = z.infer<typeof seatGuestSchema>;

export const moveGuestSchema = z.object({
  chairElementIds: z.array(uuidSchema).min(1, 'Select at least one chair').max(100),
});

export type MoveGuestInput = z.infer<typeof moveGuestSchema>;

// Phase 5 — Landing Page CMS schemas
function isSafeHref(value: string): boolean {
  if (value === '') return true;
  if (value.startsWith('#') || value.startsWith('/')) return !value.startsWith('//');
  const lower = value.toLowerCase();
  return (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:')
  );
}

function isSafeImageUrl(value: string): boolean {
  if (value.startsWith('/')) return !value.startsWith('//');
  const lower = value.toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://');
}

export const safeHrefSchema = z
  .string()
  .trim()
  .max(500, 'Link URL is too long')
  .refine(isSafeHref, {
    message: 'Link must start with #, /, http://, https://, mailto:, or tel:',
  });

export const safeImageUrlRequiredSchema = z
  .string()
  .trim()
  .min(1, 'Image URL is required')
  .max(500, 'Image URL is too long')
  .refine(isSafeImageUrl, {
    message: 'Image URL must start with /, http://, or https://',
  });

export const safeImageUrlSchema = z
  .string()
  .trim()
  .max(500, 'Image URL is too long')
  .refine((val) => val === '' || isSafeImageUrl(val), {
    message: 'Image URL must start with /, http://, or https://',
  })
  .nullable()
  .optional()
  .transform((val) => (val && val.trim() !== '' ? val.trim() : null));

export const cmsHeroContentSchema = z.object({
  eyebrow: z.string().trim().max(80).default(''),
  headline: z.string().trim().min(1, 'Hero headline is required').max(140),
  subheadline: z.string().trim().max(500).default(''),
  ctaLabel: z.string().trim().max(60).default(''),
  ctaUrl: safeHrefSchema.default(''),
  secondaryCtaLabel: z.string().trim().max(60).default(''),
  secondaryCtaUrl: safeHrefSchema.default(''),
  imageUrl: safeImageUrlSchema.default(null),
  imageCaption: z.string().trim().max(100).default(''),
  imageSubcaption: z.string().trim().max(100).default(''),
});

export type CmsHeroContent = z.infer<typeof cmsHeroContentSchema>;

export const cmsOverviewHighlightSchema = z.object({
  id: z.string().trim().min(1).max(64),
  icon: z.string().trim().max(48).default('diversity_3'),
  title: z.string().trim().min(1, 'Highlight title is required').max(100),
  description: z.string().trim().max(300).default(''),
});

export type CmsOverviewHighlight = z.infer<typeof cmsOverviewHighlightSchema>;

export const cmsOverviewStatSchema = z.object({
  id: z.string().trim().min(1).max(64),
  value: z.string().trim().min(1, 'Stat value is required').max(30),
  label: z.string().trim().min(1, 'Stat label is required').max(80),
});

export type CmsOverviewStat = z.infer<typeof cmsOverviewStatSchema>;

export const cmsOverviewContentSchema = z.object({
  eyebrow: z.string().trim().max(80).default(''),
  heading: z.string().trim().min(1, 'Overview heading is required').max(140),
  description: z.string().trim().max(1200).default(''),
  imageUrl: safeImageUrlSchema.default(null),
  highlights: z.array(cmsOverviewHighlightSchema).max(6).default([]),
  stats: z.array(cmsOverviewStatSchema).max(6).default([]),
});

export type CmsOverviewContent = z.infer<typeof cmsOverviewContentSchema>;

export const cmsPortfolioItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1, 'Portfolio title is required').max(120),
  caption: z.string().trim().max(240).default(''),
  eventType: z.enum(EVENT_TYPES),
  imageUrl: safeImageUrlRequiredSchema,
});

export type CmsPortfolioItem = z.infer<typeof cmsPortfolioItemSchema>;

export const cmsPortfolioContentSchema = z.object({
  eyebrow: z.string().trim().max(80).default(''),
  heading: z.string().trim().min(1, 'Portfolio heading is required').max(140),
  description: z.string().trim().max(400).default(''),
  items: z.array(cmsPortfolioItemSchema).max(30).default([]),
});

export type CmsPortfolioContent = z.infer<typeof cmsPortfolioContentSchema>;

export const cmsPricelistPackageSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1, 'Package name is required').max(100),
  tagline: z.string().trim().max(60).default(''),
  eventType: z.enum(PRICELIST_EVENT_TYPES),
  price: nonNegativeIdrSchema,
  inclusions: z.array(z.string().trim().min(1, 'Inclusion cannot be empty').max(160)).max(20).default([]),
  highlighted: z.boolean().default(false),
  badgeText: z.string().trim().max(40).default(''),
  ctaLabel: z.string().trim().max(60).default('Inquire Package'),
});

export type CmsPricelistPackage = z.infer<typeof cmsPricelistPackageSchema>;

export const cmsPricelistContentSchema = z.object({
  eyebrow: z.string().trim().max(80).default(''),
  heading: z.string().trim().min(1, 'Pricelist heading is required').max(140),
  description: z.string().trim().max(400).default(''),
  packages: z.array(cmsPricelistPackageSchema).max(20).default([]),
});

export type CmsPricelistContent = z.infer<typeof cmsPricelistContentSchema>;

export const cmsContactContentSchema = z.object({
  eyebrow: z.string().trim().max(80).default(''),
  heading: z.string().trim().min(1, 'Contact heading is required').max(140),
  description: z.string().trim().max(500).default(''),
  phone: z.string().trim().max(40).default(''),
  whatsapp: z.string().trim().max(40).default(''),
  instagramHandle: z.string().trim().max(80).default(''),
  instagramUrl: safeHrefSchema.default(''),
  email: z
    .string()
    .trim()
    .max(160)
    .refine((val) => val === '' || z.string().email().safeParse(val).success, {
      message: 'Enter a valid email address',
    })
    .default(''),
  serviceArea: z.string().trim().max(160).default(''),
  address: z.string().trim().max(300).default(''),
  footerCopyright: z.string().trim().max(160).default(''),
});

export type CmsContactContent = z.infer<typeof cmsContactContentSchema>;

export const cmsSectionKeySchema = z.enum(CMS_SECTION_KEYS);

export const cmsLandingContentSchema = z.object({
  hero: cmsHeroContentSchema,
  overview: cmsOverviewContentSchema,
  portfolio: cmsPortfolioContentSchema,
  pricelist: cmsPricelistContentSchema,
  contact: cmsContactContentSchema,
});

export type CmsLandingContent = z.infer<typeof cmsLandingContentSchema>;

export const CMS_SECTION_SCHEMAS: Record<CmsSectionKey, z.ZodTypeAny> = {
  hero: cmsHeroContentSchema,
  overview: cmsOverviewContentSchema,
  portfolio: cmsPortfolioContentSchema,
  pricelist: cmsPricelistContentSchema,
  contact: cmsContactContentSchema,
};

// Bride Guest Book share link
export const guestBookShareOptionsSchema = z.object({
  showPhotos: z.boolean().default(true),
  showAngpao: z.boolean().default(true),
  showPhone: z.boolean().default(false),
});

export type GuestBookShareOptions = z.infer<typeof guestBookShareOptionsSchema>;

export const DEFAULT_GUEST_BOOK_SHARE_OPTIONS: GuestBookShareOptions = {
  showPhotos: true,
  showAngpao: true,
  showPhone: false,
};

export const createGuestBookShareSchema = z.object({
  expiresAt: isoDateTimeSchema.nullable().optional(),
  options: guestBookShareOptionsSchema.partial().optional(),
});

export type CreateGuestBookShareInput = z.infer<typeof createGuestBookShareSchema>;

export const updateGuestBookShareSchema = z.object({
  isActive: z.boolean().optional(),
  expiresAt: isoDateTimeSchema.nullable().optional(),
  options: guestBookShareOptionsSchema.partial().optional(),
});

export type UpdateGuestBookShareInput = z.infer<typeof updateGuestBookShareSchema>;

export const regenerateGuestBookShareSchema = z
  .object({
    expiresAt: isoDateTimeSchema.nullable().optional(),
  })
  .optional()
  .default({});

export type RegenerateGuestBookShareInput = z.infer<typeof regenerateGuestBookShareSchema>;
