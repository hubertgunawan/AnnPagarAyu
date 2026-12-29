import type {
  AngpaoType,
  AssignmentStatus,
  BridesmaidAttendanceStatus,
  EventStatus,
  EventType,
  GuestTag,
  PhotoStatus,
} from '@ann/shared';

export interface FieldAssignmentSummary {
  id: string;
  eventId: string;
  status: AssignmentStatus;
  attendanceStatus: BridesmaidAttendanceStatus | null;
  assignedAt: string | null;
}

export interface TodayEventRecord {
  id: string;
  type: EventType;
  name: string;
  restaurantId: string;
  restaurantName: string;
  restaurantAddress: string | null;
  eventAt: string;
  bridesmaidTotal: number;
  status: EventStatus;
  queueCounter: number;
  guestCount: number;
  checkedInCount: number;
  seatedCount: number;
  hasLayout: boolean;
  myAssignment: FieldAssignmentSummary | null;
}

export interface UpcomingEventRecord {
  id: string;
  type: EventType;
  name: string;
  restaurantId: string;
  restaurantName: string;
  restaurantAddress: string | null;
  eventAt: string;
  bridesmaidTotal: number;
  status: EventStatus;
  isTodayWIB: boolean;
  assignment: FieldAssignmentSummary | null;
}

export interface GuestSeatGroup {
  tableElementId: string | null;
  tableLabel: string;
  chairElementIds: string[];
  chairNumbers: number[];
}

export interface FieldGuestRecord {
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
  angpaoType: AngpaoType | null;
  photoUrl: string | null;
  photoStatus: PhotoStatus;
  checkedInAt: string | null;
  checkedInBy: string | null;
  checkedInByName: string | null;
  seatedBy: string | null;
  seatedByName: string | null;
  seatedAt: string | null;
  chairElementIds: string[];
  chairNumbers: number[];
  tableElementId: string | null;
  tableLabel: string | null;
  seatGroups: GuestSeatGroup[];
  isSplitSeating: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FieldGuestSummary {
  totalGuests: number;
  totalPax: number;
  arrivedPax: number;
  checkedInCount: number;
  seatedCount: number;
  unseatedCount: number;
  partialCount: number;
  failedPhotoCount: number;
}

export interface FieldGuestsResponse {
  event: {
    id: string;
    name: string;
    type: EventType;
    eventAt: string;
    restaurantId: string;
    restaurantName: string;
    queueCounter: number;
  };
  summary: FieldGuestSummary;
  guests: FieldGuestRecord[];
}

export interface CheckInResponse {
  guest: FieldGuestRecord;
  queueNumber: number;
  isRepeatCheckIn: boolean;
  eventQueueCounter: number;
}

export interface PendingPhotoUpload {
  guestId: string;
  guestName: string;
  eventId: string;
  blob: Blob;
  previewUrl: string;
  status: 'uploading' | 'uploaded' | 'failed';
  error?: string;
}

export const ANGPAO_LABELS: Record<AngpaoType, string> = {
  angpao: 'Angpao',
  cingciu: 'Cingciu',
  no_angpao: 'No Angpao',
};

export function formatQueueNumber(num: number | null): string {
  if (num === null) return '';
  return `#${String(num).padStart(3, '0')}`;
}
