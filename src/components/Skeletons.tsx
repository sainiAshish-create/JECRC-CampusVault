export function ListingGridSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" aria-label="Loading listings">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div
          key={idx}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 animate-pulse"
        >
          <div className="h-3.5 w-28 bg-slate-200 rounded" />
          <div className="h-5 w-4/5 bg-slate-200 rounded" />
          <div className="h-4 w-full bg-slate-100 rounded" />
          <div className="h-4 w-2/3 bg-slate-100 rounded" />
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
            <div className="h-5 w-20 bg-slate-200 rounded" />
            <div className="h-9 w-24 bg-slate-200 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function InsightsSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-label="Loading campus insights">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
            <div className="h-3.5 w-24 bg-slate-200 rounded" />
            <div className="h-8 w-20 bg-slate-200 rounded" />
            <div className="h-3 w-32 bg-slate-100 rounded" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-80 bg-white border border-slate-200 rounded-xl p-5" />
        <div className="h-80 bg-white border border-slate-200 rounded-xl p-5" />
      </div>
    </div>
  );
}
