export const ROLES = ['admin', 'leader', 'bridesmaid'] as const;
export type Role = (typeof ROLES)[number];

export const EVENT_TYPES = ['wedding', 'engagement', 'birthday'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_STATUSES = ['draft', 'open', 'assigned', 'completed', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const GUEST_TAGS = ['VIP', 'Family', 'Vendor', 'Regular'] as const;
export type GuestTag = (typeof GUEST_TAGS)[number];

export const ANGPAO_TYPES = ['angpao', 'cingciu', 'no_angpao'] as const;
export type AngpaoType = (typeof ANGPAO_TYPES)[number];

export const PHOTO_STATUSES = ['pending', 'uploaded', 'failed', 'none'] as const;
export type PhotoStatus = (typeof PHOTO_STATUSES)[number];

export const PAYMENT_METHODS = ['bank_transfer', 'cash', 'qris', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['unpaid', 'partial', 'paid', 'overpaid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PURCHASE_TYPES = ['asset', 'non_asset'] as const;
export type PurchaseType = (typeof PURCHASE_TYPES)[number];

export const ASSET_STATUSES = ['available', 'in_use', 'broken'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const ASSIGNMENT_STATUSES = ['booked', 'assigned', 'closed', 'cancelled'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const BRIDESMAID_ATTENDANCE_STATUSES = ['present', 'late', 'absent'] as const;
export type BridesmaidAttendanceStatus = (typeof BRIDESMAID_ATTENDANCE_STATUSES)[number];

export const LAYOUT_ELEMENT_TYPES = ['stage', 'path', 'table', 'chair'] as const;
export type LayoutElementType = (typeof LAYOUT_ELEMENT_TYPES)[number];

export const TABLE_SHAPES = ['round', 'rect'] as const;
export type TableShape = (typeof TABLE_SHAPES)[number];

export const LAYOUT_CANVAS_SIZE = 2000;

export const UPLOAD_BUCKETS = ['attendance', 'receipts', 'avatars', 'cms'] as const;
export type UploadBucket = (typeof UPLOAD_BUCKETS)[number];

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const BUCKET_MAX_BYTES: Record<UploadBucket, number> = {
  attendance: 5 * 1024 * 1024,
  avatars: 5 * 1024 * 1024,
  receipts: 10 * 1024 * 1024,
  cms: 10 * 1024 * 1024,
};

export const CMS_SECTION_KEYS = ['hero', 'overview', 'portfolio', 'pricelist', 'contact'] as const;
export type CmsSectionKey = (typeof CMS_SECTION_KEYS)[number];

export const PRICELIST_EVENT_TYPES = ['wedding', 'engagement', 'birthday', 'all'] as const;
export type PricelistEventType = (typeof PRICELIST_EVENT_TYPES)[number];

export const REPORT_TYPES = ['guest-book', 'financial', 'assets', 'performance'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const GUEST_BOOK_SHARE_DEFAULT_EXPIRY_DAYS = 30;
