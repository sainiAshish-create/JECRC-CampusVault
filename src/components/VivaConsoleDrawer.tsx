import { useState } from 'react';
import {
  ChevronDown,
  Copy,
  Database,
  RotateCcw,
  Terminal,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { SNOWFLAKE_DDL_SCRIPT } from '../data/seedData';
import type { ObservabilityLog, SnowflakeMode, SnowflakeStatusInfo } from '../types';
import { formatShortTime } from '../utils/validation';

interface Props {
  isOpen: boolean;
  onToggle: () => void;
  logs: ObservabilityLog[];
  mode: SnowflakeMode;
  serverStatus: SnowflakeStatusInfo;
  onClearLogs: () => void;
  onResetSeed: () => void;
}

export function VivaConsoleDrawer({
  isOpen,
  onToggle,
  logs,
  mode,
  serverStatus,
  onClearLogs,
  onResetSeed,
}: Props) {
  const [tab, setTab] = useState<'logs' | 'schema'>('logs');
  const [copied, setCopied] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(SNOWFLAKE_DDL_SCRIPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  if (!isOpen) {
    return null;
  }

  return (
    <section
      aria-label="System Observability and Viva Console"
      className="fixed bottom-0 left-0 right-0 z-50 bg-slate-950 text-slate-100 border-t border-slate-800 shadow-2xl flex flex-col max-h-[75dvh] md:max-h-[52dvh] min-h-[260px] rounded-t-3xl md:rounded-none overflow-hidden pb-[env(safe-area-inset-bottom)]"
    >
      {/* Mobile grab handle */}
      <div className="pt-2 pb-1 flex justify-center bg-slate-900 md:hidden shrink-0">
        <span className="w-10 h-1 rounded-full bg-slate-700" />
      </div>
      {/* Header bar */}
      <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-900 shrink-0">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Terminal className="w-4 h-4 text-blue-400" />
            <span>Observability & Viva Console</span>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('logs')}
              className={`px-2.5 py-1 text-xs rounded transition-colors ${
                tab === 'logs'
                  ? 'bg-slate-700 text-white font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              SQL Log ({logs.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('schema')}
              className={`px-2.5 py-1 text-xs rounded transition-colors ${
                tab === 'schema'
                  ? 'bg-slate-700 text-white font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              ER Schema DDL
            </button>
          </div>

          <span className="hidden sm:inline text-xs text-slate-400 font-mono">
            {mode === 'live' ? 'LIVE /api/v2/statements' : 'DEMO MOCK ENGINE'} · {serverStatus.database}.{serverStatus.schema}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {tab === 'logs' ? (
            <>
              {confirmResetOpen ? (
                <div
                  role="alertdialog"
                  aria-label="Confirm demo data reset"
                  className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded bg-rose-950/90 border border-rose-700 text-xs text-rose-100"
                >
                  <span>Are you sure you want to reset demo data?</span>
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmResetOpen(false);
                      onResetSeed();
                    }}
                    className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold transition-colors"
                  >
                    Confirm Reset
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                  title="Reset demo database to initial JECRC seed data"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Seed
                </button>
              )}
              <button
                type="button"
                onClick={onClearLogs}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleCopySchema}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied DDL' : 'Copy CREATE TABLE'}
            </button>
          )}
          <button
            type="button"
            onClick={onToggle}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors"
            aria-label="Collapse console"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggle}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors hidden sm:inline-flex"
            aria-label="Close console"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-auto p-4 font-mono text-xs">
        {tab === 'logs' ? (
          logs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 py-8">
              <Database className="w-6 h-6 mb-2 opacity-60" />
              <p>Interact with CampusVault to inspect parameterized Snowflake SQL statements.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="py-2 pr-4 font-medium whitespace-nowrap">Timestamp</th>
                    <th className="py-2 pr-4 font-medium whitespace-nowrap">Status</th>
                    <th className="py-2 pr-4 font-medium whitespace-nowrap">Latency</th>
                    <th className="py-2 pr-4 font-medium whitespace-nowrap">Action</th>
                    <th className="py-2 font-medium">Executed Parameterized SQL & Bindings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {logs.map((entry) => {
                    const statusColor =
                      entry.status === '200 OK'
                        ? 'text-emerald-400'
                        : entry.status === 'FALLBACK'
                          ? 'text-amber-400'
                          : 'text-red-400';

                    const bindingsSummary = Object.entries(entry.bindings)
                      .map(([k, v]) => `:${k}="${v.value}"`)
                      .join(', ');

                    return (
                      <tr key={entry.id} className="hover:bg-slate-900/70 align-top">
                        <td className="py-2.5 pr-4 text-slate-400 whitespace-nowrap tabular-nums">
                          {formatShortTime(entry.timestamp)}
                        </td>
                        <td className={`py-2.5 pr-4 whitespace-nowrap font-semibold ${statusColor}`}>
                          {entry.status}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-300 whitespace-nowrap tabular-nums">
                          {entry.latencyMs} ms
                        </td>
                        <td className="py-2.5 pr-4 text-blue-300 whitespace-nowrap">
                          {entry.action}
                        </td>
                        <td className="py-2.5 text-slate-200 min-w-[320px]">
                          <p className="break-words">{entry.statement}</p>
                          {bindingsSummary && (
                            <p className="text-slate-400 mt-1 break-all">
                              Bindings: [{bindingsSummary}]
                            </p>
                          )}
                          {entry.note && (
                            <p className="text-slate-500 mt-0.5 font-sans text-[11px]">
                              {entry.note} · {entry.rowCount} row{entry.rowCount === 1 ? '' : 's'}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <pre className="text-slate-200 leading-relaxed whitespace-pre-wrap break-words bg-slate-900/60 border border-slate-800 rounded-lg p-4">
            {SNOWFLAKE_DDL_SCRIPT}
          </pre>
        )}
      </div>
    </section>
  );
}
