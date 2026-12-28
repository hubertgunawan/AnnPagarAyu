import type {
  AngpaoType,
  AssetStatus,
  AssignmentStatus,
  BridesmaidAttendanceStatus,
  CmsContactContent,
  CmsLandingContent,
  CmsSectionKey,
  EventStatus,
  EventType,
  GuestBookShareOptions,
  GuestTag,
  LayoutElementType,
  PaymentMethod,
  PaymentStatus,
  PhotoStatus,
  PurchaseType,
  Role,
  TableShape,
} from '@ann/shared';

export interface AdminUserRecord {
  id: string;
  name: string;
  username: string;
  role: Role;
  photoUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantRecord {
  id: string;
  name: string;
  address: string | null;
  notes: string | null;
  eventCount: number;
  hasPreviousLayout: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EventRecord {
  id: string;
  type: EventType;
  name: string;
  restaurantId: string;
  restaurantName: string;
  eventAt: string;
  price: number;
  bridesmaidTotal: number;
  status: EventStatus;
  queueCounter: number;
  paidAmount: number;
  outstanding: number;
  paymentStatus: PaymentStatus;
  guestCount: number;
  totalGuestPax: number;
  assignedCount: number;
  bookedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GuestRecord {
  id: string;
  eventId: string;
  name: string;
  totalPax: number;
  arrivedPax: number;
  phoneNumber: string | null;
  tag: GuestTag;
  qrCode: string;
  isWalkIn: boolean;
  queueNumber: number | null;
  angpaoType: string | null;
  photoUrl: string | null;
  photoStatus: string;
  checkedInAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GuestSummary {
  totalGuests: number;
  totalPax: number;
  arrivedPax: number;
  checkedInCount: number;
}

export interface QrSheetItem {
  id: string;
  name: string;
  totalPax: number;
  tag: GuestTag;
  phoneNumber: string | null;
  qrCode: string;
  qrDataUrl: string;
}

export interface PaymentRecord {
  id: string;
  eventId: string;
  eventName: string;
  restaurantName: string;
  amount: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  receiptUrl: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface EventPaymentSummary {
  eventId: string;
  eventName: string;
  eventType: EventType;
  eventAt: string;
  eventStatus: EventStatus;
  restaurantName: string;
  price: number;
  paidAmount: number;
  outstanding: number;
  paymentCount: number;
  paymentStatus: PaymentStatus;
}

export interface PurchaseRecord {
  id: string;
  type: PurchaseType;
  name: string;
  amount: number;
  quantity: number;
  purchaseDate: string;
  notes: string | null;
  linkedAssetId: string | null;
  linkedAssetStatus: AssetStatus | null;
  createdAt: string;
}

export interface AssetRecord {
  id: string;
  purchaseId: string | null;
  name: string;
  quantity: number;
  status: AssetStatus;
  notes: string | null;
  updatedAt: string;
  purchaseName: string | null;
  purchaseAmount: number | null;
  purchaseDate: string | null;
}

export interface DashboardResponse {
  kpis: {
    upcomingEventsCount: number;
    totalRevenueCollected: number;
    totalOutstanding: number;
    pendingBookingRequestsCount: number;
    failedPhotoUploadsCount: number;
  };
  upcomingEvents: Array<{
    id: string;
    type: EventType;
    name: string;
    restaurantName: string;
    eventAt: string;
    price: number;
    bridesmaidTotal: number;
    status: EventStatus;
    paidAmount: number;
    assignedCount: number;
    outstanding: number;
    paymentStatus: PaymentStatus;
  }>;
  recentPayments: Array<{
    id: string;
    eventId: string;
    eventName: string;
    amount: number;
    paymentDate: string;
    paymentMethod: PaymentMethod;
  }>;
  pendingBookings: Array<{
    id: string;
    eventId: string;
    eventName: string;
    eventAt: string;
    userName: string;
    requestedAt: string | null;
  }>;
  failedPhotos: Array<{
    id: string;
    guestName: string;
    eventId: string;
    eventName: string;
    checkedInAt: string | null;
  }>;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank Transfer',
  cash: 'Cash',
  qris: 'QRIS',
  other: 'Other',
};

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  available: 'Available',
  in_use: 'In Use',
  broken: 'Broken',
};

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  wedding: 'Wedding',
  engagement: 'Engagement',
  birthday: 'Birthday',
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  assigned: 'Assigned',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export interface StaffingSummary {
  target: number;
  assignedCount: number;
  bookedCount: number;
  cancelledCount: number;
  state: 'understaffed' | 'exact' | 'overstaffed';
  difference: number;
}

export interface AssignmentRecord {
  id: string;
  eventId: string;
  userId: string;
  userName: string;
  username: string;
  userRole: Role;
  userPhotoUrl: string | null;
  userIsActive: boolean;
  status: AssignmentStatus;
  attendanceStatus: BridesmaidAttendanceStatus | null;
  requestedAt: string | null;
  assignedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  updatedAt: string;
}

export interface StaffOption {
  id: string;
  name: string;
  username: string;
  role: Role;
  photoUrl: string | null;
}

export interface EventAssignmentsResponse {
  event: {
    id: string;
    type: EventType;
    name: string;
    restaurantId: string;
    restaurantName: string;
    eventAt: string;
    bridesmaidTotal: number;
    status: EventStatus;
  };
  staffing: StaffingSummary;
  assignments: AssignmentRecord[];
  availableStaff: StaffOption[];
}

export interface OpenEventRecord {
  id: string;
  type: EventType;
  name: string;
  restaurantId: string;
  restaurantName: string;
  eventAt: string;
  bridesmaidTotal: number;
  status: EventStatus;
  assignedCount: number;
  bookedCount: number;
  bookingState: 'available' | 'booked' | 'assigned' | 'cancelled' | 'closed';
  myAssignment: {
    id: string;
    eventId: string;
    status: AssignmentStatus;
    attendanceStatus: BridesmaidAttendanceStatus | null;
    requestedAt: string | null;
    assignedAt: string | null;
    cancelledAt: string | null;
    cancelReason: string | null;
  } | null;
}

export interface LayoutRecord {
  id: string;
  eventId: string;
  canvasWidth: number;
  canvasHeight: number;
  sourceLayoutId: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PreloadCandidate {
  layoutId: string;
  eventId: string;
  eventName: string;
  eventAt: string;
  updatedAt: string;
  elementCount: number;
}

export interface LayoutElementRecord {
  id: string;
  layoutId?: string;
  parentTableId: string | null;
  type: LayoutElementType;
  label: string | null;
  shape: TableShape | null;
  chairNumber: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  meta: Record<string, unknown> | null;
}

export interface SeatAssignmentRecord {
  id: string;
  eventId: string;
  guestId: string;
  chairElementId: string;
  assignedAt: string;
  assignedBy: string | null;
  guestName: string;
  totalPax: number;
  arrivedPax: number;
  tag: GuestTag;
  checkedInAt: string | null;
  seatedAt: string | null;
}

export interface LayoutGuestRecord {
  id: string;
  name: string;
  totalPax: number;
  arrivedPax: number;
  phoneNumber: string | null;
  tag: GuestTag;
  checkedInAt: string | null;
  seatedAt: string | null;
  chairElementIds: string[];
  tableLabel: string | null;
}

export interface EventLayoutResponse {
  preloaded?: boolean;
  event: {
    id: string;
    name: string;
    type: EventType;
    restaurantId: string;
    restaurantName: string;
    eventAt: string;
    status: EventStatus;
  };
  layout: LayoutRecord | null;
  preloadCandidate: PreloadCandidate | null;
  elements: LayoutElementRecord[];
  seatAssignments: SeatAssignmentRecord[];
  guests: LayoutGuestRecord[];
}

export const ASSIGNMENT_STATUS_LABELS: Record<AssignmentStatus, string> = {
  booked: 'Booked',
  assigned: 'Assigned',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

export const ATTENDANCE_STATUS_LABELS: Record<BridesmaidAttendanceStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
};

export const ANGPAO_TYPE_LABELS: Record<AngpaoType, string> = {
  angpao: 'Angpao',
  cingciu: 'Cingciu',
  no_angpao: 'No Angpao',
};

export const PHOTO_STATUS_LABELS: Record<PhotoStatus, string> = {
  pending: 'Pending',
  uploaded: 'Uploaded',
  failed: 'Failed',
  none: 'None',
};

export interface CmsSectionMeta {
  updatedAt: string | null;
  updatedByName: string | null;
  isDefault: boolean;
}

export interface CmsPublicResponse {
  sections: CmsLandingContent;
  updatedAt: string | null;
}

export interface CmsAdminResponse {
  sections: CmsLandingContent;
  meta: Record<CmsSectionKey, CmsSectionMeta>;
  updatedAt: string | null;
}

export interface GuestBookReportRow {
  id: string;
  name: string;
  tag: GuestTag;
  isWalkIn: boolean;
  phoneNumber: string | null;
  totalPax: number;
  arrivedPax: number;
  queueNumber: number | null;
  angpaoType: AngpaoType | null;
  tableLabel: string | null;
  chairNumbers: number[];
  checkedInAt: string | null;
  checkedInByName: string | null;
  seatedAt: string | null;
  seatedByName: string | null;
  photoUrl: string | null;
  photoStatus: PhotoStatus;
}

export interface GuestBookReportResponse {
  event: {
    id: string;
    name: string;
    type: EventType;
    eventAt: string;
    status: EventStatus;
    restaurantName: string;
  };
  summary: {
    totalGuests: number;
    totalPax: number;
    arrivedPax: number;
    checkedInCount: number;
    seatedCount: number;
    walkInCount: number;
    angpaoCount: number;
    cingciuCount: number;
    noAngpaoCount: number;
    photoUploadedCount: number;
    photoFailedCount: number;
  };
  rows: GuestBookReportRow[];
}

export interface FinancialReportEventRow {
  eventId: string;
  eventName: string;
  eventType: EventType;
  eventAt: string;
  eventStatus: EventStatus;
  restaurantName: string;
  price: number;
  collected: number;
  outstanding: number;
  paymentCount: number;
  paymentStatus: PaymentStatus;
}

export interface FinancialReportPurchaseRow {
  id: string;
  type: PurchaseType;
  name: string;
  amount: number;
  quantity: number;
  purchaseDate: string;
  notes: string | null;
}

export interface FinancialReportResponse {
  filters: {
    from: string | null;
    to: string | null;
    eventId: string | null;
    includeCancelled: boolean;
  };
  summary: {
    eventCount: number;
    totalRevenue: number;
    totalCollected: number;
    totalOutstanding: number;
    assetPurchasesTotal: number;
    nonAssetPurchasesTotal: number;
    totalPurchases: number;
    netCashflow: number;
  };
  events: FinancialReportEventRow[];
  purchases: FinancialReportPurchaseRow[];
}

export interface AssetsReportResponse {
  summary: {
    totalItems: number;
    totalUnits: number;
    totalPurchaseCost: number;
    byStatus: Record<AssetStatus, { items: number; units: number; purchaseCost: number }>;
  };
  rows: AssetRecord[];
}

export interface PerformanceReportRow {
  userId: string;
  name: string;
  username: string;
  role: Role;
  isActive: boolean;
  photoUrl: string | null;
  assignedEventsCount: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  unmarkedAttendanceCount: number;
  cancelledJobsCount: number;
  guestsSeatedCount: number;
  paxSeatedTotal: number;
  attendanceRate: number | null;
}

export interface PerformanceReportResponse {
  filters: {
    from: string | null;
    to: string | null;
    role: string;
  };
  summary: {
    staffCount: number;
    totalAssignedEvents: number;
    totalPresent: number;
    totalLate: number;
    totalAbsent: number;
    totalCancelledJobs: number;
    totalGuestsSeated: number;
  };
  rows: PerformanceReportRow[];
}

export type GuestBookShareStatus = 'active' | 'expired' | 'revoked';

export interface GuestBookShareRecord {
  id: string;
  eventId: string;
  token: string;
  sharePath: string;
  isActive: boolean;
  isExpired: boolean;
  status: GuestBookShareStatus;
  expiresAt: string | null;
  options: GuestBookShareOptions;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EventGuestBookShareResponse {
  event: {
    id: string;
    name: string;
    eventAt: string;
  };
  defaultExpiresAt: string;
  share: GuestBookShareRecord | null;
}

export type PublicGuestArrivalStatus = 'not_arrived' | 'partial' | 'arrived';

export interface PublicGuestBookGuest {
  id: string;
  name: string;
  tag: GuestTag;
  isWalkIn: boolean;
  totalPax: number;
  arrivedPax: number;
  queueNumber: number | null;
  tableLabel: string | null;
  chairNumbers: number[];
  checkedInAt: string | null;
  seatedAt: string | null;
  arrivalStatus: PublicGuestArrivalStatus;
  angpaoType: AngpaoType | null;
  phoneNumber: string | null;
  hasPhoto: boolean;
  photoUrl: string | null;
  photoDownloadUrl: string | null;
}

export interface PublicGuestBookResponse {
  event: {
    name: string;
    type: EventType;
    eventAt: string;
    restaurantName: string;
  };
  share: {
    expiresAt: string | null;
    options: GuestBookShareOptions;
  };
  summary: {
    totalGuests: number;
    totalPax: number;
    arrivedPax: number;
    arrivalPercent: number;
    checkedInCount: number;
    partialCount: number;
    notArrivedCount: number;
    seatedCount: number;
    walkInCount: number;
    photoCount: number;
    angpaoCount: number | null;
    cingciuCount: number | null;
    noAngpaoCount: number | null;
  };
  filteredCount: number;
  rows: PublicGuestBookGuest[];
  contact: CmsContactContent;
  generatedAt: string;
}

export interface PublicGuestBookErrorDetails {
  code?: 'NOT_FOUND' | 'REVOKED' | 'EXPIRED';
  contact?: CmsContactContent;
}
