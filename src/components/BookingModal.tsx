import { useState } from 'react';
import type { FormEvent } from 'react';
import { Calendar, Clock, MessageSquare, ShieldCheck, X } from 'lucide-react';
import type { RentalListing, UserRecord } from '../types';
import { formatCurrency, validatePickupSlot } from '../utils/validation';

interface Props {
  listing: RentalListing | null;
  currentUser: UserRecord;
  onClose: () => void;
  onConfirmBooking: (params: {
    listing_id: string;
    pickup_slot: string;
    initial_message?: string;
  }) => Promise<void>;
}

export function BookingModal({ listing, currentUser, onClose, onConfirmBooking }: Props) {
  const [pickupSlot, setPickupSlot] = useState(
    listing ? `Today, 6:00 PM — ${listing.hostel_block}` : ''
  );
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!listing) return null;

  const returnPreview =
    listing.duration_type === 'HOURLY'
      ? 'Return reminder: 3 hours after handover OTP verification.'
      : listing.duration_type === 'DAILY'
        ? 'Return reminder: Tomorrow before 8:00 PM at pickup gate.'
        : listing.duration_type === 'EVENT_PASS'
          ? 'Return reminder: Next day by 12:00 PM (laundered or dry-bagged).'
          : 'Return reminder: Last day of RTU end-semester practical week.';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validation = validatePickupSlot(pickupSlot);
    if (validation) {
      setError(validation);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onConfirmBooking({
        listing_id: listing.id,
        pickup_slot: pickupSlot,
        initial_message: message,
      });
      setMessage('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request booking.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 id="booking-modal-title" className="text-base font-semibold text-slate-900">
              Request Campus Rental
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generates a 4-digit Handover OTP for safe exchange
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
            aria-label="Close booking dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Listing summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <p className="text-sm font-semibold text-slate-900">{listing.title}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 mt-1.5">
              <span>Owner: {listing.owner_name}</span>
              <span aria-hidden="true">·</span>
              <span>{listing.hostel_block}</span>
              <span aria-hidden="true">·</span>
              <span>Size {listing.size}</span>
              <span aria-hidden="true">·</span>
              <span>{listing.condition}</span>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-600">
                Rent <strong className="text-slate-900 font-mono tabular-nums">{formatCurrency(listing.price)}</strong>
                <span className="text-slate-400"> / {listing.duration_type.replace('_', ' ')}</span>
              </span>
              <span className="text-slate-600">
                Refundable deposit <strong className="text-slate-900 font-mono tabular-nums">{formatCurrency(listing.deposit)}</strong>
              </span>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              Preferred Pickup Slot & Gate *
            </label>
            <input
              type="text"
              required
              value={pickupSlot}
              onChange={(e) => setPickupSlot(e.target.value)}
              placeholder={`Today, 6:00 PM — ${listing.hostel_block}`}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
              Quick Note to Owner (Optional)
            </label>
            <textarea
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={`Hi ${listing.owner_name.split(' ')[0]}, I'm ${currentUser.name} (${currentUser.branch} Sem ${currentUser.sem}). Can we meet near the lobby?`}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* Return reminder & OTP preview */}
          <div className="space-y-2 text-xs text-slate-600 bg-blue-50/60 border border-blue-100 rounded-lg p-3.5">
            <div className="flex items-start gap-2">
              <Clock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p>{returnPreview}</p>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p>
                Once Owner {listing.owner_name} approves your request, a unique 4-digit OTP will appear on your screen to share at pickup.
              </p>
            </div>
          </div>

          {error && <p className="text-xs text-red-700 font-medium">{error}</p>}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 rounded-lg transition-colors"
            >
              {submitting ? 'Sending Request...' : 'Request Rent'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
