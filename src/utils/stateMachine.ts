import type { BookingStatus, CheckoutDuration } from '../types';

export const TRACKER_STEPS: { status: BookingStatus; label: string; shortLabel: string }[] = [
  { status: 'REQUESTED', label: 'Order Placed', shortLabel: 'Placed' },
  { status: 'APPROVED', label: 'Owner Accepted', shortLabel: 'Accepted' },
  { status: 'READY_FOR_PICKUP', label: 'Ready for Pickup', shortLabel: 'Ready' },
  { status: 'ACTIVE_BORROW', label: 'Picked Up (OTP Verified)', shortLabel: 'Picked Up' },
  { status: 'COMPLETED', label: 'Returned & Rated', shortLabel: 'Returned' },
];

export const BOOKING_FLOW_ORDER: BookingStatus[] = [
  'REQUESTED',
  'APPROVED',
  'READY_FOR_PICKUP',
  'ACTIVE_BORROW',
  'RETURN_PENDING',
  'COMPLETED',
];

const ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  REQUESTED: ['APPROVED', 'CANCELLED'],
  APPROVED: ['READY_FOR_PICKUP', 'CANCELLED'],
  READY_FOR_PICKUP: ['ACTIVE_BORROW'],
  ACTIVE_BORROW: ['RETURN_PENDING'],
  RETURN_PENDING: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const CANCEL_WINDOW_MS = 5 * 60 * 1000;

export function getCancelRemainingMs(createdAt: string, nowMs: number = Date.now()): number {
  const createdMs = new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) return 0;
  return Math.max(0, CANCEL_WINDOW_MS - (nowMs - createdMs));
}

export function canBorrowerCancelBooking(
  status: BookingStatus,
  createdAt: string,
  nowMs: number = Date.now()
): boolean {
  const isCancellableStatus = status === 'REQUESTED' || status === 'APPROVED';
  if (!isCancellableStatus) return false;
  return nowMs - new Date(createdAt).getTime() <= CANCEL_WINDOW_MS;
}

export function formatCountdownMmSs(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function canTransition(current: BookingStatus, next: BookingStatus): boolean {
  return ALLOWED_TRANSITIONS[current].includes(next);
}

export function assertValidTransition(current: BookingStatus, next: BookingStatus): void {
  if (!canTransition(current, next)) {
    throw new Error(`Invalid booking state transition: ${current} → ${next}`);
  }
}

export function getTrackerStepIndex(status: BookingStatus): number {
  switch (status) {
    case 'REQUESTED':
      return 0;
    case 'APPROVED':
      return 1;
    case 'READY_FOR_PICKUP':
      return 2;
    case 'ACTIVE_BORROW':
      return 3;
    case 'RETURN_PENDING':
      return 3;
    case 'COMPLETED':
      return 4;
    case 'CANCELLED':
      return -1;
  }
}

export function getStatusLabel(status: BookingStatus): string {
  switch (status) {
    case 'REQUESTED':
      return 'Order Placed';
    case 'APPROVED':
      return 'Owner Accepted';
    case 'READY_FOR_PICKUP':
      return 'Ready for Pickup';
    case 'ACTIVE_BORROW':
      return 'Picked Up (OTP Verified)';
    case 'RETURN_PENDING':
      return 'Return Pending';
    case 'COMPLETED':
      return 'Returned & Rated';
    case 'CANCELLED':
      return 'Cancelled';
  }
}

export function getStatusBadgeClass(status: BookingStatus): string {
  switch (status) {
    case 'REQUESTED':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'APPROVED':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'READY_FOR_PICKUP':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'ACTIVE_BORROW':
      return 'bg-slate-900 text-white border-slate-900';
    case 'RETURN_PENDING':
      return 'bg-amber-50 text-amber-800 border-amber-300';
    case 'COMPLETED':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'CANCELLED':
      return 'bg-rose-50 text-rose-700 border-rose-200';
  }
}

export function calculateDurationPrice(basePrice: number, duration: CheckoutDuration): number {
  switch (duration) {
    case 'Hourly':
      return Math.max(20, Math.round(basePrice * 0.45));
    case '1 Day':
      return Math.round(basePrice);
    case 'Weekly':
      return Math.round(basePrice * 2.1);
    case 'Semester':
      return Math.round(basePrice * 3.4);
  }
}

export function generateFourDigitOtp(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return String(num);
}

export function calculateUpdatedTrustScore(
  currentScore: number,
  newRating: number,
  returnedOnTime: boolean
): number {
  const clampedRating = Math.min(5, Math.max(1, newRating));
  const punctualityBonus = returnedOnTime ? 0.04 : -0.18;
  const weighted = currentScore * 0.78 + clampedRating * 0.22 + punctualityBonus;
  return Number(Math.min(5.0, Math.max(1.0, weighted)).toFixed(2));
}
