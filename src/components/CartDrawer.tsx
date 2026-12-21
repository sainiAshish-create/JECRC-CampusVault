import { useState } from 'react';
import {
  ArrowRight,
  MapPin,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { PICKUP_LOCATIONS } from '../data/seedData';
import type { CartItem, CheckoutDuration } from '../types';
import { calculateDurationPrice } from '../utils/stateMachine';
import { formatCurrency } from '../utils/validation';
import { ProductThumbnail } from './ProductThumbnail';

interface Props {
  isOpen: boolean;
  items: CartItem[];
  onClose: () => void;
  onUpdateDuration: (listingId: string, duration: CheckoutDuration) => void;
  onRemoveItem: (listingId: string) => void;
  onProceedToPayment: (params: {
    pickup_location: string;
    pickup_slot: string;
  }) => void;
}

const DURATIONS: CheckoutDuration[] = ['Hourly', '1 Day', 'Weekly', 'Semester'];

export function CartDrawer({
  isOpen,
  items,
  onClose,
  onUpdateDuration,
  onRemoveItem,
  onProceedToPayment,
}: Props) {
  const [pickupLocation, setPickupLocation] = useState(PICKUP_LOCATIONS[0]);
  const [pickupSlot, setPickupSlot] = useState('Today, 6:00 PM');

  if (!isOpen) return null;

  const rentSubtotal = items.reduce(
    (sum, item) => sum + calculateDurationPrice(item.listing.price, item.duration),
    0
  );
  const depositTotal = items.reduce((sum, item) => sum + item.listing.deposit, 0);
  const grandTotal = rentSubtotal + depositTotal;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
    >
      <div
        className="fixed inset-0 bg-slate-950/50"
        onClick={onClose}
      />

      <div className="relative w-full md:max-w-md bg-white max-h-[90dvh] md:max-h-none md:h-full rounded-t-3xl md:rounded-none shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
        {/* Mobile grab handle */}
        <div className="pt-2.5 pb-1 flex justify-center md:hidden shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Header */}
        <div className="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Campus Cart</h2>
              <p className="text-xs text-slate-500">
                {items.length} item{items.length === 1 ? '' : 's'} selected
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close cart"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900 mb-1">Your cart is empty</h3>
            <p className="text-xs text-slate-500 max-w-xs">
              Add a lab coat, blazer, calculator, or drafter to choose your rental duration and proceed to payment.
            </p>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Items */}
              <div className="space-y-3">
                {items.map((item) => {
                  const unitRent = calculateDurationPrice(item.listing.price, item.duration);
                  return (
                    <div
                      key={item.listing.id}
                      className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 flex gap-3"
                    >
                      <div className="w-20 h-16 rounded-xl overflow-hidden bg-white shrink-0">
                        <ProductThumbnail listing={item.listing} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900 line-clamp-1">
                            {item.listing.title}
                          </p>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.listing.id)}
                            className="text-slate-400 hover:text-rose-600 p-0.5 shrink-0"
                            aria-label="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Owner: {item.listing.owner_name}
                        </p>

                        {/* Duration Selector */}
                        <div className="flex flex-wrap items-center gap-1 mt-2">
                          {DURATIONS.map((dur) => (
                            <button
                              key={dur}
                              type="button"
                              onClick={() => onUpdateDuration(item.listing.id, dur)}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                                item.duration === dur
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white border border-slate-200 text-slate-600 hover:border-indigo-300'
                              }`}
                            >
                              {dur}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center justify-between text-[11px] mt-2">
                          <span className="font-mono font-bold text-slate-900">
                            Rent {formatCurrency(unitRent)}
                          </span>
                          <span className="text-slate-500 font-mono">
                            + {formatCurrency(item.listing.deposit)} deposit
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pickup Location */}
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                  Pickup Location
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {PICKUP_LOCATIONS.map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => setPickupLocation(loc)}
                      className={`px-3 py-2 min-h-[40px] rounded-xl text-xs font-medium text-left border transition-colors ${
                        pickupLocation === loc
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={pickupSlot}
                  onChange={(e) => setPickupSlot(e.target.value)}
                  placeholder="Today, 6:00 PM"
                  className="w-full h-11 rounded-xl border border-slate-200 px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Footer Totals & Proceed to Payment */}
            <div className="border-t border-slate-200 bg-slate-50 p-5 space-y-3 shrink-0">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Rental Fee</span>
                  <span className="font-mono tabular-nums">{formatCurrency(rentSubtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Refundable Security Deposit</span>
                  <span className="font-mono tabular-nums">{formatCurrency(depositTotal)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-900 pt-2 border-t border-slate-200">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums">{formatCurrency(grandTotal)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onProceedToPayment({
                    pickup_location: pickupLocation,
                    pickup_slot: pickupSlot.trim() || 'Today, 6:00 PM',
                  })
                }
                className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Proceed to Pay {formatCurrency(grandTotal)}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
