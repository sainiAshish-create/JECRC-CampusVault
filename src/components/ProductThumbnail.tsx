import { useState } from 'react';
import { BookOpen, Cpu, Compass, Shirt, Sparkles } from 'lucide-react';
import type { RentalListing } from '../types';

interface Props {
  listing: RentalListing;
  className?: string;
}

export function ProductThumbnail({ listing, className = '' }: Props) {
  const [imgFailed, setImgFailed] = useState(false);

  if (listing.image_url && !imgFailed) {
    return (
      <img
        src={listing.image_url}
        alt={listing.title}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 ${className}`}
      />
    );
  }

  // Polished studio-lit fallback showcase for items without a photo
  if (listing.image_kind === 'books') {
    return (
      <div className={`w-full h-full bg-gradient-to-br from-slate-100 via-indigo-50 to-slate-200 flex items-center justify-center p-6 transition-transform duration-300 group-hover:scale-105 ${className}`}>
        <div className="relative flex items-end justify-center gap-1.5">
          <div className="w-16 h-24 rounded-md bg-slate-900 shadow-lg transform -rotate-6 flex flex-col justify-between p-2.5 text-white">
            <span className="text-[8px] font-mono text-indigo-300">RTU</span>
            <span className="text-[9px] font-bold leading-tight">DBMS Notes</span>
          </div>
          <div className="w-18 h-28 rounded-md bg-indigo-600 shadow-xl z-10 flex flex-col justify-between p-2.5 text-white">
            <BookOpen className="w-4 h-4 text-indigo-200" />
            <div>
              <span className="block text-[8px] font-mono text-indigo-200">SEM {listing.sem_tag || 5}</span>
              <span className="block text-[10px] font-bold leading-tight">PYQ Pack</span>
            </div>
          </div>
          <div className="w-16 h-22 rounded-md bg-emerald-600 shadow-lg transform rotate-6 flex flex-col justify-between p-2.5 text-white">
            <span className="text-[8px] font-mono text-emerald-100">LAB</span>
            <span className="text-[9px] font-bold leading-tight">Manual</span>
          </div>
        </div>
      </div>
    );
  }

  if (listing.image_kind === 'kit') {
    return (
      <div className={`w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex flex-col items-center justify-center p-5 text-white transition-transform duration-300 group-hover:scale-105 ${className}`}>
        <div className="w-14 h-14 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center mb-3">
          <Cpu className="w-7 h-7 text-emerald-400" />
        </div>
        <span className="text-xs font-mono tracking-wider text-slate-300">ELECTRONICS KIT</span>
      </div>
    );
  }

  const fallbackIcon =
    listing.image_kind === 'kurta' || listing.image_kind === 'blazer' || listing.image_kind === 'suit' ? (
      <Shirt className="w-8 h-8 text-indigo-600" />
    ) : listing.image_kind === 'drafter' || listing.image_kind === 'tscale' ? (
      <Compass className="w-8 h-8 text-indigo-600" />
    ) : (
      <Sparkles className="w-8 h-8 text-indigo-600" />
    );

  return (
    <div className={`w-full h-full bg-gradient-to-br from-slate-100 to-indigo-50 flex flex-col items-center justify-center p-5 transition-transform duration-300 group-hover:scale-105 ${className}`}>
      <div className="w-14 h-14 rounded-2xl bg-white shadow-sm flex items-center justify-center mb-2">
        {fallbackIcon}
      </div>
      <span className="text-[11px] font-medium text-slate-600 text-center line-clamp-1">
        {listing.title}
      </span>
    </div>
  );
}
