type BadgeTone = 'seated' | 'warning' | 'reserved' | 'danger' | 'neutral' | 'champagne';

const TONE_CLASSES: Record<BadgeTone, string> = {
  seated: 'bg-status-seated-bg text-status-seated',
  warning: 'bg-status-warning-bg text-status-warning',
  reserved: 'bg-status-reserved-bg text-status-reserved',
  danger: 'bg-status-danger-bg text-status-danger',
  neutral: 'bg-surface-container-high text-on-surface-variant',
  champagne: 'bg-secondary-container text-on-secondary-container',
};

interface StatusBadgeProps {
  label: string;
  tone?: BadgeTone;
}

export function StatusBadge({ label, tone = 'neutral' }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}

export function paymentStatusTone(status: string): BadgeTone {
  if (status === 'paid') return 'seated';
  if (status === 'partial') return 'warning';
  if (status === 'overpaid') return 'reserved';
  return 'danger';
}

export function eventStatusTone(status: string): BadgeTone {
  if (status === 'completed' || status === 'assigned') return 'seated';
  if (status === 'open') return 'champagne';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

export function assetStatusTone(status: string): BadgeTone {
  if (status === 'available') return 'seated';
  if (status === 'in_use') return 'reserved';
  return 'danger';
}

export function guestTagTone(tag: string): BadgeTone {
  if (tag === 'VIP') return 'champagne';
  if (tag === 'Family') return 'reserved';
  if (tag === 'Vendor') return 'warning';
  return 'neutral';
}

export function assignmentStatusTone(status: string): BadgeTone {
  if (status === 'assigned') return 'seated';
  if (status === 'booked') return 'warning';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

export function attendanceStatusTone(status: string | null): BadgeTone {
  if (status === 'present') return 'seated';
  if (status === 'late') return 'warning';
  if (status === 'absent') return 'danger';
  return 'neutral';
}
