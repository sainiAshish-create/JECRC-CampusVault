import { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
  MessageSquare,
  PackageCheck,
  RefreshCw,
  Send,
  ShieldCheck,
  Star,
  WifiOff,
} from 'lucide-react';
import type {
  BookingRecord,
  BookingStatus,
  RentalListing,
  SyncSource,
  UserRecord,
} from '../types';
import {
  canBorrowerCancelBooking,
  formatCountdownMmSs,
  getCancelRemainingMs,
  getStatusBadgeClass,
  getStatusLabel,
  getTrackerStepIndex,
  TRACKER_STEPS,
} from '../utils/stateMachine';
import { normalizeRollNumber } from '../utils/ocrParser';
import { formatCurrency, formatShortDate } from '../utils/validation';
import { ProductThumbnail } from './ProductThumbnail';

interface Props {
  bookings: BookingRecord[];
  listings: RentalListing[];
  users: UserRecord[];
  currentUser: UserRecord;
  initialTab?: 'borrowing' | 'lending';
  syncSource?: SyncSource;
  lastSyncedAt?: string | null;
  refreshing?: boolean;
  onRefresh?: (opts?: { silent?: boolean }) => Promise<void> | void;
  onTransition: (params: {
    booking_id: string;
    next_status: BookingStatus;
    otp_input?: string;
    rating?: number;
    return_condition?: 'Excellent' | 'Good' | 'Minor Wear' | 'Damaged';
    return_on_time?: boolean;
  }) => Promise<void>;
  onSendMessage: (bookingId: string, text: string) => Promise<void>;
}

type RoleTab = 'borrowing' | 'lending';

function getStateKey(userRollNo: string, bookingId: string): string {
  return `${userRollNo.toUpperCase()}::${bookingId}`;
}

const OrderTrackingCard = memo(function OrderTrackingCard({
  booking,
  listing,
  role,
  borrowerName,
  ownerName,
  nowMs,
  otpInput,
  onOtpChange,
  chatDraft,
  onChatDraftChange,
  onTransition,
  onSendMessage,
}: {
  booking: BookingRecord;
  listing?: RentalListing;
  role: 'BORROWER' | 'OWNER';
  borrowerName: string;
  ownerName: string;
  nowMs: number;
  otpInput: string;
  onOtpChange: (value: string) => void;
  chatDraft: string;
  onChatDraftChange: (value: string) => void;
  onTransition: Props['onTransition'];
  onSendMessage: Props['onSendMessage'];
}) {
  const [chatOpen, setChatOpen] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [returnCondition, setReturnCondition] = useState<
    'Excellent' | 'Good' | 'Minor Wear' | 'Damaged'
  >('Good');
  const [onTime, setOnTime] = useState(true);
  const [busy, setBusy] = useState(false);
  const [inlineErr, setInlineErr] = useState<string | null>(null);

  const stepIndex = getTrackerStepIndex(booking.status);
  const ownerRollNo = listing?.owner_roll_no || '—';
  const cancelRemainingMs = getCancelRemainingMs(booking.created_at, nowMs);
  const canCancel =
    role === 'BORROWER' &&
    canBorrowerCancelBooking(booking.status, booking.created_at, nowMs);
  const isCodOrder =
    booking.payment_status === 'COD_PENDING' ||
    booking.payment_method === 'Cash at Pickup';
  const refundBadge =
    booking.refund_status && booking.refund_status !== 'NONE'
      ? booking.refund_status
      : isCodOrder
        ? 'VOID'
        : 'REFUND_INITIATED';

  const runTransition = async (params: Parameters<Props['onTransition']>[0]) => {
    setInlineErr(null);
    setBusy(true);
    try {
      await onTransition(params);
      if (params.next_status === 'ACTIVE_BORROW') {
        onOtpChange('');
      }
    } catch (err) {
      setInlineErr(err instanceof Error ? err.message : 'Unable to update order status.');
    } finally {
      setBusy(false);
    }
  };

  const handleChatSend = async () => {
    if (!chatDraft.trim()) return;
    setBusy(true);
    try {
      await onSendMessage(booking.id, chatDraft);
      onChatDraftChange('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
      <div className="p-4 sm:p-5 space-y-5">
        {/* Top Row: Thumb + Order Info */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 min-w-0">
          <div className="flex items-start gap-3 sm:gap-4 min-w-0">
            {listing && (
              <div className="w-20 h-16 rounded-xl overflow-hidden bg-slate-100 shrink-0 hidden sm:block">
                <ProductThumbnail listing={listing} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="font-mono text-xs font-semibold text-slate-600 break-all">
                  {booking.id}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusBadgeClass(booking.status)}`}
                >
                  {getStatusLabel(booking.status)}
                </span>
                <span className="text-[11px] text-slate-400">
                  {formatShortDate(booking.created_at)}
                </span>
              </div>
              <h3 className="text-base font-bold text-slate-900 break-words">
                {listing?.title || booking.listing_id}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 min-w-0">
                <span className="break-words">
                  <strong className="text-slate-800">Borrower:</strong>{' '}
                  {normalizeRollNumber(borrowerName) !==
                  normalizeRollNumber(booking.borrower_roll_no) ? (
                    <>
                      {borrowerName}{' '}
                      <span className="font-mono text-slate-400 break-all">
                        ({booking.borrower_roll_no})
                      </span>
                    </>
                  ) : (
                    <span className="font-mono text-slate-700 break-all">
                      {booking.borrower_roll_no}
                    </span>
                  )}
                </span>
                <span aria-hidden="true" className="text-slate-300 hidden sm:inline">·</span>
                <span className="break-words">
                  <strong className="text-slate-800">Owner:</strong> {ownerName}{' '}
                  <span className="font-mono text-slate-400 break-all">({ownerRollNo})</span>
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 min-w-0">
                <span className="inline-flex items-center gap-1 break-words">
                  <MapPin className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  {booking.pickup_location || listing?.hostel_block} ({booking.pickup_slot})
                </span>
                <span aria-hidden="true" className="text-slate-300 hidden sm:inline">·</span>
                <span>{booking.duration_label || '1 Day'}</span>
                <span aria-hidden="true" className="text-slate-300 hidden sm:inline">·</span>
                <span className="font-mono font-semibold text-slate-800">
                  Rent {formatCurrency(booking.total_rent || listing?.price || 0)} + Dep {formatCurrency(booking.deposit_amount ?? listing?.deposit ?? 0)}
                </span>
              </div>

              {/* Payment Proof Badge */}
              {(() => {
                const totalAmount =
                  (booking.total_rent || listing?.price || 0) +
                  (booking.deposit_amount ?? listing?.deposit ?? 0);
                const isCod =
                  booking.payment_status === 'COD_PENDING' ||
                  booking.payment_method === 'Cash at Pickup';
                const displayMethod =
                  booking.payment_method === 'Demo UPI' || booking.payment_method === 'PhonePe'
                    ? 'UPI'
                    : booking.payment_method || 'UPI';
                const txnLabel = booking.transaction_id || `TXN-${booking.id.replace(/\D/g, '').slice(-6)}`;

                return isCod ? (
                  <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 max-w-full">
                    <span>CASH AT PICKUP ({formatCurrency(totalAmount)})</span>
                  </div>
                ) : (
                  <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 max-w-full break-all">
                    <span>
                      PAID via {displayMethod} ({formatCurrency(totalAmount)})
                    </span>
                    <span aria-hidden="true" className="text-emerald-400">•</span>
                    <span className="font-mono font-semibold text-emerald-900">{txnLabel}</span>
                  </div>
                );
              })()}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setChatOpen((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-stretch sm:self-start"
          >
            <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />
            Chat ({booking.messages.length})
          </button>
        </div>

        {/* Swiggy/Canteen-Style 5-Step Progress Tracker (hidden when CANCELLED) */}
        {booking.status !== 'CANCELLED' && (
          <>
            <div className="sm:hidden pl-1 space-y-0">
              {TRACKER_STEPS.map((step, idx) => {
            const completed = idx < stepIndex || booking.status === 'COMPLETED';
            const active = idx === stepIndex && booking.status !== 'COMPLETED';
            const isLast = idx === TRACKER_STEPS.length - 1;
            return (
              <div key={step.status} className="flex items-start gap-3">
                <div className="flex flex-col items-center shrink-0">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold transition-colors ${
                      completed
                        ? 'bg-emerald-500 text-white'
                        : active
                          ? 'bg-indigo-600 text-white ring-4 ring-indigo-100'
                          : 'bg-slate-100 text-slate-400 border border-slate-200'
                    }`}
                  >
                    {completed ? <Check className="w-3 h-3" /> : idx + 1}
                  </div>
                  {!isLast && (
                    <div
                      className={`w-0.5 h-5 my-0.5 rounded-full ${
                        idx < stepIndex ? 'bg-emerald-500' : 'bg-slate-200'
                      }`}
                    />
                  )}
                </div>
                <div className={`pt-0.5 ${isLast ? '' : 'pb-3'}`}>
                  <span
                    className={`text-xs leading-tight ${
                      active
                        ? 'text-indigo-700 font-bold'
                        : completed
                          ? 'text-emerald-700 font-semibold'
                          : 'text-slate-400 font-medium'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="hidden sm:block pb-1">
          <div className="grid grid-cols-5 gap-2">
            {TRACKER_STEPS.map((step, idx) => {
              const completed = idx < stepIndex || booking.status === 'COMPLETED';
              const active = idx === stepIndex && booking.status !== 'COMPLETED';
              return (
                <div key={step.status} className="flex flex-col items-center text-center gap-1.5">
                  <div className="w-full flex items-center">
                    <div
                      className={`h-1 flex-1 rounded-full ${
                        idx === 0 ? 'invisible' : idx <= stepIndex ? 'bg-emerald-500' : 'bg-slate-200'
                      }`}
                    />
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
                        completed
                          ? 'bg-emerald-500 text-white shadow-sm'
                          : active
                            ? 'bg-indigo-600 text-white ring-4 ring-indigo-100'
                            : 'bg-slate-100 text-slate-400 border border-slate-200'
                      }`}
                    >
                      {completed ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                    </div>
                    <div
                      className={`h-1 flex-1 rounded-full ${
                        idx === TRACKER_STEPS.length - 1
                          ? 'invisible'
                          : idx < stepIndex
                            ? 'bg-emerald-500'
                            : 'bg-slate-200'
                      }`}
                    />
                  </div>
                  <span
                    className={`text-[11px] leading-tight font-medium ${
                      active
                        ? 'text-indigo-700 font-semibold'
                        : completed
                          ? 'text-emerald-700'
                          : 'text-slate-400'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
              );
              })}
            </div>
          </div>
          </>
        )}

        {/* Role-Specific Action Panels */}
        {booking.status === 'REQUESTED' && role === 'BORROWER' && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-amber-900">
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Order placed! Waiting for Owner <strong>{ownerName}</strong> to accept and generate your 4-digit OTP.
              </span>
            </div>
            <span className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 text-xs font-semibold text-amber-800 whitespace-nowrap">
              Waiting for Owner Acceptance
            </span>
          </div>
        )}

        {booking.status === 'REQUESTED' && role === 'OWNER' && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-amber-950">
              <p className="font-semibold">
                New request from{' '}
                {normalizeRollNumber(borrowerName) !==
                normalizeRollNumber(booking.borrower_roll_no)
                  ? `${borrowerName} (${booking.borrower_roll_no})`
                  : booking.borrower_roll_no}
              </p>
              <p className="text-amber-800 mt-0.5">
                Accepting notifies {borrowerName} and creates their unique pickup OTP.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => runTransition({ booking_id: booking.id, next_status: 'APPROVED' })}
              className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap"
            >
              Accept Order
            </button>
          </div>
        )}

        {booking.status === 'APPROVED' && role === 'BORROWER' && (
          <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-indigo-600" />
                Owner Accepted — Preparing Pickup
              </p>
              <p className="text-xs text-indigo-700 mt-1">
                Share OTP with <strong>{ownerName}</strong> at pickup ({booking.pickup_location})
              </p>
            </div>
            <div className="px-4 py-2 rounded-xl bg-white border border-indigo-300 font-mono text-2xl font-extrabold tracking-[0.25em] text-slate-900 tabular-nums shadow-xs">
              {booking.handover_otp}
            </div>
          </div>
        )}

        {booking.status === 'APPROVED' && role === 'OWNER' && (
          <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-indigo-900">
              <p className="font-semibold">Order accepted! Pack item for handover.</p>
              <p className="text-indigo-700 mt-0.5">
                Mark Ready for Pickup to send a live alert to {borrowerName} ({booking.pickup_location}).
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runTransition({ booking_id: booking.id, next_status: 'READY_FOR_PICKUP' })
              }
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap"
            >
              <PackageCheck className="w-4 h-4" />
              Mark Ready for Pickup
            </button>
          </div>
        )}

        {booking.status === 'READY_FOR_PICKUP' && role === 'BORROWER' && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                <PackageCheck className="w-4 h-4 text-emerald-600" />
                Ready for Pickup at {booking.pickup_location}!
              </p>
              <p className="text-xs text-emerald-800 mt-1">
                Share OTP with <strong>{ownerName}</strong> to complete handover:
              </p>
            </div>
            <div className="px-4 py-2 rounded-xl bg-white border-2 border-emerald-400 font-mono text-2xl font-extrabold tracking-[0.25em] text-slate-900 tabular-nums shadow-xs">
              {booking.handover_otp}
            </div>
          </div>
        )}

        {booking.status === 'READY_FOR_PICKUP' && role === 'OWNER' && (
          <div className="rounded-xl bg-slate-900 text-white p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <KeyRound className="w-4 h-4" />
              <label htmlFor={`otp-${booking.id}`}>
                Enter Borrower OTP ({borrowerName}) to Confirm Handover
              </label>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <input
                id={`otp-${booking.id}`}
                type="text"
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                value={otpInput}
                onChange={(e) => onOtpChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4-digit OTP"
                className="w-full sm:w-40 min-h-[44px] sm:min-h-0 rounded-xl bg-white text-slate-900 px-3.5 py-2 text-sm font-mono font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
              <button
                type="button"
                disabled={busy || otpInput.length !== 4}
                onClick={() =>
                  runTransition({
                    booking_id: booking.id,
                    next_status: 'ACTIVE_BORROW',
                    otp_input: otpInput,
                  })
                }
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:bg-slate-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                Verify OTP & Hand Over
              </button>
            </div>
          </div>
        )}

        {booking.status === 'ACTIVE_BORROW' && role === 'BORROWER' && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-700">
              Picked up & OTP verified! Click below when returning this item to <strong>{ownerName}</strong>.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runTransition({ booking_id: booking.id, next_status: 'RETURN_PENDING' })
              }
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-indigo-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Initiate Return
            </button>
          </div>
        )}

        {booking.status === 'ACTIVE_BORROW' && role === 'OWNER' && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-700">
            Item is currently with <strong>{borrowerName}</strong>. You’ll get a notification to inspect & rate once they initiate return.
          </div>
        )}

        {booking.status === 'RETURN_PENDING' && role === 'BORROWER' && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            Return initiated. Waiting for Owner <strong>{ownerName}</strong> to confirm return & rate.
          </div>
        )}

        {booking.status === 'RETURN_PENDING' && role === 'OWNER' && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
            <p className="text-xs font-bold text-amber-950">
              Confirm Return from {borrowerName} & Rate Condition
            </p>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <select
                value={returnCondition}
                onChange={(e) =>
                  setReturnCondition(
                    e.target.value as 'Excellent' | 'Good' | 'Minor Wear' | 'Damaged'
                  )
                }
                className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="Excellent">Condition: Excellent</option>
                <option value="Good">Condition: Good</option>
                <option value="Minor Wear">Condition: Minor Wear</option>
                <option value="Damaged">Condition: Damaged</option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onTime}
                  onChange={(e) => setOnTime(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600"
                />
                On time
              </label>

              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className="p-0.5"
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star
                      className={`w-4 h-4 ${
                        star <= rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runTransition({
                  booking_id: booking.id,
                  next_status: 'COMPLETED',
                  rating,
                  return_condition: returnCondition,
                  return_on_time: onTime,
                })
              }
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
            >
              Confirm Return & Update Trust Score
            </button>
          </div>
        )}

        {booking.status === 'COMPLETED' && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-700 font-medium">
            <CheckCircle2 className="w-4 h-4" />
            <span>Returned & Rated</span>
            <span aria-hidden="true">·</span>
            <span>Condition: {booking.return_condition || 'Good'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{booking.rating ?? 5}/5 stars</span>
          </div>
        )}

        {booking.status === 'CANCELLED' && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-rose-900 min-w-0">
              <Ban className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-bold">Order Cancelled</p>
                <p className="text-rose-700 mt-0.5">
                  {refundBadge === 'VOID'
                    ? 'Cash at Pickup charge has been voided. Pickup OTP disabled.'
                    : 'Refund & security deposit release initiated. Pickup OTP disabled.'}
                  {booking.cancelled_at && (
                    <span className="ml-1.5 text-[11px] text-rose-500">
                      ({formatShortDate(booking.cancelled_at)})
                    </span>
                  )}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-white border border-rose-300 font-mono text-[11px] font-bold text-rose-700 whitespace-nowrap">
              {refundBadge}
            </span>
          </div>
        )}

        {/* Borrower 5-minute cancellation window */}
        {canCancel && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
            {!confirmCancelOpen ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>Cancel available: {formatCountdownMmSs(cancelRemainingMs)}</span>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setInlineErr(null);
                    setConfirmCancelOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] sm:min-h-0 rounded-xl bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 disabled:opacity-50 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Cancel Order
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <p className="text-xs text-slate-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>
                    Cancel this order?{' '}
                    <strong>
                      {isCodOrder
                        ? 'Cash at Pickup will be marked VOID.'
                        : 'Payment & deposit will be marked REFUND_INITIATED.'}
                    </strong>{' '}
                    ({formatCountdownMmSs(cancelRemainingMs)} left)
                  </span>
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmCancelOpen(false)}
                    className="px-3 py-2 min-h-[38px] sm:min-h-0 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    Keep Order
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await runTransition({
                        booking_id: booking.id,
                        next_status: 'CANCELLED',
                      });
                      setConfirmCancelOpen(false);
                    }}
                    className="px-3 py-2 min-h-[38px] sm:min-h-0 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    Yes, Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {inlineErr && (
          <p className="text-xs font-semibold text-rose-600">{inlineErr}</p>
        )}

        {/* In-App Chat */}
        {chatOpen && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
              {booking.messages.length === 0 ? (
                <p className="text-xs text-slate-400">No messages yet.</p>
              ) : (
                booking.messages.map((m) => (
                  <div key={m.id} className="bg-slate-50 rounded-xl px-3 py-2 text-xs">
                    <div className="flex justify-between text-[11px] text-slate-500 mb-0.5">
                      <span className="font-semibold text-slate-700">{m.sender_name}</span>
                      <span>{formatShortDate(m.sent_at)}</span>
                    </div>
                    <p className="text-slate-800">{m.text}</p>
                  </div>
                ))
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={chatDraft}
                onChange={(e) => onChatDraftChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleChatSend();
                  }
                }}
                placeholder="Message about pickup gate or time..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={busy || !chatDraft.trim()}
                onClick={handleChatSend}
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white disabled:bg-slate-300"
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
});

export function BookingsLifecycleView({
  bookings,
  listings,
  users,
  currentUser,
  initialTab = 'borrowing',
  syncSource = 'shared-backend',
  lastSyncedAt,
  refreshing = false,
  onRefresh,
  onTransition,
  onSendMessage,
}: Props) {
  const [roleTab, setRoleTab] = useState<RoleTab>(initialTab);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const tickId = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tickId);
  }, []);

  useEffect(() => {
    setOtpInputs({});
    setChatDrafts({});
  }, [currentUser.roll_no]);

  useEffect(() => {
    setRoleTab(initialTab);
  }, [initialTab]);

  // Re-fetch on mount, tab switch, focus/visibility change, and 3-second polling
  useEffect(() => {
    if (!onRefresh) return;
    void onRefresh({ silent: true });

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void onRefresh({ silent: true });
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void onRefresh({ silent: true });
      }
    }, 3000);

    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(pollId);
    };
  }, [onRefresh, roleTab, currentUser.roll_no]);

  const isLocalPreview = syncSource === 'offline-cache' || syncSource === 'demo-local';

  const syncBadge =
    syncSource === 'snowflake'
      ? {
          label: 'Live Snowflake Sync',
          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        }
      : syncSource === 'shared-backend'
        ? {
            label: 'Live Shared Sync',
            cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          }
        : syncSource === 'offline-cache'
          ? {
              label: 'Offline Cache (Fallback)',
              cls: 'bg-rose-50 text-rose-700 border-rose-200',
            }
          : {
              label: 'Demo Mock (Local Only)',
              cls: 'bg-amber-50 text-amber-800 border-amber-200',
            };

  const listingMap = useMemo(
    () => new Map(listings.map((l) => [l.id, l])),
    [listings]
  );

  const currentRoll = normalizeRollNumber(currentUser.roll_no);

  const userNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) map.set(normalizeRollNumber(u.roll_no), u.name);
    map.set(currentRoll, currentUser.name);
    return map;
  }, [users, currentRoll, currentUser.name]);

  const borrowingBookings = useMemo(
    () =>
      bookings
        .filter((b) => normalizeRollNumber(b.borrower_roll_no) === currentRoll)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [bookings, currentRoll]
  );

  const lendingBookings = useMemo(
    () =>
      bookings
        .filter((b) => {
          const listing = listingMap.get(b.listing_id);
          return Boolean(listing && normalizeRollNumber(listing.owner_roll_no) === currentRoll);
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [bookings, listingMap, currentRoll]
  );

  const activeList = roleTab === 'borrowing' ? borrowingBookings : lendingBookings;
  const activeRole: 'BORROWER' | 'OWNER' = roleTab === 'borrowing' ? 'BORROWER' : 'OWNER';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Live Order Tracking
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 break-words flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Signed in as <strong className="text-slate-800">{currentUser.name}</strong> ({currentUser.roll_no}) · Trust Score{' '}
              <span className="font-mono font-bold text-emerald-600">
                {currentUser.trust_score.toFixed(2)}
              </span>
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${syncBadge.cls}`}
            >
              {syncBadge.label}
            </span>
            {lastSyncedAt && (
              <span className="text-[10px] text-slate-400 font-mono">
                {new Date(lastSyncedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            )}
          </p>
        </div>

        <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
          <div className="flex-1 sm:flex-initial grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-2xl" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'borrowing'}
              onClick={() => setRoleTab('borrowing')}
              className={`px-3 sm:px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 sm:gap-2 ${
                roleTab === 'borrowing'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="truncate">I am Borrowing</span>
              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 shrink-0">
                {borrowingBookings.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'lending'}
              onClick={() => setRoleTab('lending')}
              className={`px-3 sm:px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 sm:gap-2 ${
                roleTab === 'lending'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="truncate">I am Lending</span>
              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 shrink-0">
                {lendingBookings.length}
              </span>
            </button>
          </div>
          {onRefresh && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void onRefresh({ silent: false })}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors shrink-0 disabled:opacity-60"
              aria-label="Refresh bookings"
              title="Refresh bookings from backend"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      {isLocalPreview && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-amber-900"
        >
          <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Offline / Local Preview — cross-device sync paused</span>
        </div>
      )}

      {activeList.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm text-slate-500">
          {roleTab === 'borrowing'
            ? 'No orders placed yet. Add any campus item to your cart or tap Quick Rent.'
            : 'No incoming requests for your listed items right now.'}
        </div>
      ) : (
        <div className="space-y-4">
          {activeList.map((booking) => {
            const listing = listingMap.get(booking.listing_id);
            const borrowerRoll = normalizeRollNumber(booking.borrower_roll_no);
            const directName = (booking.borrower_name || '').trim();
            const mapName = (userNameMap.get(borrowerRoll) || '').trim();
            const msgSenderName = (
              booking.messages.find(
                (m) =>
                  normalizeRollNumber(m.sender_roll_no) === borrowerRoll &&
                  typeof m.sender_name === 'string' &&
                  m.sender_name.trim() &&
                  normalizeRollNumber(m.sender_name) !== borrowerRoll
              )?.sender_name || ''
            ).trim();
            const borrowerName =
              (directName && normalizeRollNumber(directName) !== borrowerRoll
                ? directName
                : '') ||
              (mapName && normalizeRollNumber(mapName) !== borrowerRoll ? mapName : '') ||
              msgSenderName ||
              borrowerRoll;
            const ownerName =
              listing?.owner_name ||
              (listing ? userNameMap.get(normalizeRollNumber(listing.owner_roll_no)) : undefined) ||
              'Campus Owner';
            const stateKey = getStateKey(currentUser.roll_no, booking.id);

            return (
              <OrderTrackingCard
                key={`${currentUser.roll_no}-${booking.id}`}
                booking={booking}
                listing={listing}
                role={activeRole}
                borrowerName={borrowerName}
                ownerName={ownerName}
                nowMs={nowMs}
                otpInput={otpInputs[stateKey] || ''}
                onOtpChange={(val) => setOtpInputs((prev) => ({ ...prev, [stateKey]: val }))}
                chatDraft={chatDrafts[stateKey] || ''}
                onChatDraftChange={(val) => setChatDrafts((prev) => ({ ...prev, [stateKey]: val }))}
                onTransition={onTransition}
                onSendMessage={onSendMessage}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
