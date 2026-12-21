import { memo } from 'react';
import { Bell, MapPin, ShoppingCart, Zap } from 'lucide-react';
import type { RentalListing } from '../types';
import { formatCurrency } from '../utils/validation';
import { ProductThumbnail } from './ProductThumbnail';

interface Props {
  listing: RentalListing;
  isOwnListing: boolean;
  inCart: boolean;
  onAddToCart: (listing: RentalListing) => void;
  onQuickRent: (listing: RentalListing) => void;
  onNotify: (listing: RentalListing) => void;
}

export const ListingCard = memo(function ListingCard({
  listing,
  isOwnListing,
  inCart,
  onAddToCart,
  onQuickRent,
  onNotify,
}: Props) {
  const isAvailable = listing.status === 'AVAILABLE';

  const durationSuffix =
    listing.duration_type === 'HOURLY'
      ? '/hr'
      : listing.duration_type === 'DAILY'
        ? '/day'
        : listing.duration_type === 'EVENT_PASS'
          ? '/event'
          : '/sem';

  const statusBadge =
    listing.status === 'AVAILABLE'
      ? { text: 'Available', cls: 'bg-emerald-500 text-white' }
      : listing.status === 'RESERVED'
        ? { text: 'Reserved', cls: 'bg-amber-500 text-white' }
        : { text: 'High Demand', cls: 'bg-rose-500 text-white' };

  return (
    <article className="group bg-white rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md transition-transform duration-200 overflow-hidden flex flex-col">
      {/* Product Photo Container */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
        <ProductThumbnail listing={listing} />

        {/* Subtle gradient scrim for crisp overlays */}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-transparent pointer-events-none" />

        {/* Top-left Condition pill */}
        <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/95 text-slate-800 shadow-sm">
          {listing.condition}
        </span>

        {/* Top-right Availability / Urgent pill */}
        <span
          className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm ${
            listing.urgent_pickup && isAvailable ? 'bg-amber-500 text-white' : statusBadge.cls
          }`}
        >
          {listing.urgent_pickup && isAvailable ? 'Urgent Ready' : statusBadge.text}
        </span>

        {/* Bottom-left Price Tag Overlay */}
        <div className="absolute bottom-3 left-3 flex items-baseline gap-1 px-2.5 py-1 rounded-lg bg-slate-950/90 text-white">
          <span className="text-sm font-bold font-mono tabular-nums">
            {formatCurrency(listing.price)}
          </span>
          <span className="text-[11px] text-slate-300">{durationSuffix}</span>
        </div>

        {/* Bottom-right Deposit tag */}
        <span className="absolute bottom-3 right-3 text-[11px] font-medium text-white/95 drop-shadow">
          Deposit {formatCurrency(listing.deposit)}
        </span>
      </div>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col">
        <h3 className="text-[15px] font-semibold text-slate-900 leading-snug line-clamp-1 mb-1">
          {listing.title}
        </h3>
        <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed mb-3">
          {listing.description}
        </p>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 mb-4">
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-indigo-500" />
            {listing.hostel_block}
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>Size {listing.size}</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="truncate">{listing.owner_name}</span>
        </div>

        {/* Action Buttons */}
        <div className="mt-auto pt-3 border-t border-slate-100">
          {isOwnListing ? (
            <div className="py-2 text-center rounded-xl bg-slate-50 text-xs font-medium text-slate-500">
              Listed by You
            </div>
          ) : isAvailable ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onAddToCart(listing)}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  inCart
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                }`}
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                {inCart ? 'In Cart' : 'Add to Cart'}
              </button>
              <button
                type="button"
                onClick={() => onQuickRent(listing)}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                Quick Rent
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onNotify(listing)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              Request / Notify Me
            </button>
          )}
        </div>
      </div>
    </article>
  );
});
