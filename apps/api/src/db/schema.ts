import type { GuestBookShareOptions } from '@ann/shared';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['admin', 'leader', 'bridesmaid']);
export const eventTypeEnum = pgEnum('event_type', ['wedding', 'engagement', 'birthday']);
export const eventStatusEnum = pgEnum('event_status', [
  'draft',
  'open',
  'assigned',
  'completed',
  'cancelled',
]);
export const angpaoTypeEnum = pgEnum('angpao_type', ['angpao', 'cingciu', 'no_angpao']);
export const photoStatusEnum = pgEnum('photo_status', ['pending', 'uploaded', 'failed', 'none']);
export const purchaseTypeEnum = pgEnum('purchase_type', ['asset', 'non_asset']);
export const assetStatusEnum = pgEnum('asset_status', ['available', 'in_use', 'broken']);
export const assignmentStatusEnum = pgEnum('assignment_status', [
  'booked',
  'assigned',
  'closed',
  'cancelled',
]);
export const bridesmaidAttendanceEnum = pgEnum('bridesmaid_attendance', [
  'present',
  'late',
  'absent',
]);
export const layoutElementTypeEnum = pgEnum('layout_element_type', [
  'stage',
  'path',
  'table',
  'chair',
]);
export const guestTagEnum = pgEnum('guest_tag', ['VIP', 'Family', 'Vendor', 'Regular']);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: userRoleEnum('role').notNull(),
  photoUrl: text('photo_url'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('refresh_tokens_user_id_idx').on(table.userId)]
);

export const restaurants = pgTable('restaurants', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  address: text('address'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const events = pgTable(
  'events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    type: eventTypeEnum('type').notNull(),
    name: text('name').notNull(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    eventAt: timestamp('event_at', { withTimezone: true }).notNull(),
    price: bigint('price', { mode: 'number' }).notNull(),
    bridesmaidTotal: integer('bridesmaid_total').notNull(),
    status: eventStatusEnum('status').notNull().default('draft'),
    queueCounter: integer('queue_counter').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('events_event_at_idx').on(table.eventAt),
    check('events_price_non_negative', sql`${table.price} >= 0`),
    check('events_bridesmaid_total_positive', sql`${table.bridesmaidTotal} >= 0`),
  ]
);

export const eventAssignments = pgTable(
  'event_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    status: assignmentStatusEnum('status').notNull(),
    attendanceStatus: bridesmaidAttendanceEnum('attendance_status'),
    requestedAt: timestamp('requested_at', { withTimezone: true }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('event_assignments_event_user_uq').on(table.eventId, table.userId),
    index('event_assignments_user_status_idx').on(table.userId, table.status),
    index('event_assignments_event_status_idx').on(table.eventId, table.status),
  ]
);

export const guests = pgTable(
  'guests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    totalPax: integer('total_pax').notNull(),
    arrivedPax: integer('arrived_pax').notNull().default(0),
    phoneNumber: text('phone_number'),
    tag: guestTagEnum('tag').notNull().default('Regular'),
    qrCode: text('qr_code').notNull().unique(),
    isWalkIn: boolean('is_walk_in').notNull().default(false),
    queueNumber: integer('queue_number'),
    angpaoType: angpaoTypeEnum('angpao_type'),
    photoUrl: text('photo_url'),
    photoStatus: photoStatusEnum('photo_status').notNull().default('none'),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    checkedInBy: uuid('checked_in_by').references(() => users.id),
    seatedBy: uuid('seated_by').references(() => users.id),
    seatedAt: timestamp('seated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('guests_event_name_idx').on(table.eventId, table.name),
    uniqueIndex('guests_event_queue_number_uq')
      .on(table.eventId, table.queueNumber)
      .where(sql`${table.queueNumber} IS NOT NULL`),
    check('guests_total_pax_positive', sql`${table.totalPax} > 0`),
    check('guests_arrived_pax_non_negative', sql`${table.arrivedPax} >= 0`),
  ]
);

export const layouts = pgTable('layouts', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id')
    .notNull()
    .unique()
    .references(() => events.id, { onDelete: 'cascade' }),
  canvasWidth: integer('canvas_width').notNull().default(2000),
  canvasHeight: integer('canvas_height').notNull().default(2000),
  sourceLayoutId: uuid('source_layout_id').references((): AnyPgColumn => layouts.id, {
    onDelete: 'set null',
  }),
  updatedBy: uuid('updated_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const layoutElements = pgTable(
  'layout_elements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    layoutId: uuid('layout_id')
      .notNull()
      .references(() => layouts.id, { onDelete: 'cascade' }),
    parentTableId: uuid('parent_table_id').references((): AnyPgColumn => layoutElements.id, {
      onDelete: 'cascade',
    }),
    type: layoutElementTypeEnum('type').notNull(),
    label: text('label'),
    shape: text('shape'),
    chairNumber: integer('chair_number'),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    rotation: integer('rotation').notNull().default(0),
    meta: jsonb('meta'),
  },
  (table) => [
    index('layout_elements_layout_id_idx').on(table.layoutId),
    uniqueIndex('layout_elements_table_chair_uq')
      .on(table.layoutId, table.parentTableId, table.chairNumber)
      .where(sql`${table.parentTableId} IS NOT NULL AND ${table.chairNumber} IS NOT NULL`),
  ]
);

export const seatAssignments = pgTable('seat_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id')
    .notNull()
    .references(() => events.id, { onDelete: 'cascade' }),
  guestId: uuid('guest_id')
    .notNull()
    .references(() => guests.id, { onDelete: 'cascade' }),
  chairElementId: uuid('chair_element_id')
    .notNull()
    .unique()
    .references(() => layoutElements.id, { onDelete: 'cascade' }),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  assignedBy: uuid('assigned_by').references(() => users.id),
});

// Outstanding balance is always computed as events.price - COALESCE(SUM(payments.amount), 0).
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    paymentDate: timestamp('payment_date', { withTimezone: true }).notNull(),
    paymentMethod: text('payment_method').notNull(),
    receiptUrl: text('receipt_url'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payments_event_id_idx').on(table.eventId),
    check('payments_amount_positive', sql`${table.amount} > 0`),
  ]
);

export const purchases = pgTable(
  'purchases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    type: purchaseTypeEnum('type').notNull(),
    name: text('name').notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    quantity: integer('quantity').notNull().default(1),
    purchaseDate: timestamp('purchase_date', { withTimezone: true }).notNull().defaultNow(),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('purchases_amount_non_negative', sql`${table.amount} >= 0`),
    check('purchases_quantity_positive', sql`${table.quantity} > 0`),
  ]
);

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    purchaseId: uuid('purchase_id').references(() => purchases.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    quantity: integer('quantity').notNull().default(1),
    status: assetStatusEnum('status').notNull().default('available'),
    notes: text('notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('assets_quantity_non_negative', sql`${table.quantity} >= 0`)]
);

export const cmsSections = pgTable('cms_sections', {
  id: uuid('id').defaultRandom().primaryKey(),
  sectionKey: text('section_key').notNull().unique(),
  content: jsonb('content').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const guestBookShares = pgTable('guest_book_shares', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id')
    .notNull()
    .unique()
    .references(() => events.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  options: jsonb('options').$type<GuestBookShareOptions>().notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
