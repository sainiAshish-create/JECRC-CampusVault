import { AlertTriangle, CheckCircle2, Info, X, AlertCircle, RotateCcw } from 'lucide-react';
import type { ToastNotice } from '../types';

interface Props {
  toasts: ToastNotice[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: Props) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed top-20 right-4 z-[80] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const icon =
          toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          ) : toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          ) : toast.tone === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
          );

        const borderClass =
          toast.tone === 'success'
            ? 'border-emerald-200'
            : toast.tone === 'error'
              ? 'border-rose-200'
              : toast.tone === 'warning'
                ? 'border-amber-200'
                : 'border-indigo-200';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto bg-white border ${borderClass} rounded-2xl shadow-lg px-4 py-3 flex items-start gap-3`}
          >
            {icon}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900">{toast.title}</p>
              {toast.message && (
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  {toast.message}
                </p>
              )}
              {toast.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onRetry?.();
                    onDismiss(toast.id);
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-slate-400 hover:text-slate-700 p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
