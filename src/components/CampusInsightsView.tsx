import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import type { CampusInsightsData } from '../types';
import { formatCurrency } from '../utils/validation';
import { InsightsSkeleton } from './Skeletons';

interface Props {
  data: CampusInsightsData | null;
  loading: boolean;
  onRefresh: () => void;
}

const CHART_COLORS = ['#4f46e5', '#0f172a', '#10b981', '#f59e0b'];

export function CampusInsightsView({ data, loading, onRefresh }: Props) {
  if (loading || !data) {
    return <InsightsSkeleton />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Campus Insights (Snowflake Analytics)
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 break-words">
            Live SQL aggregations across USERS, RENTAL_LISTINGS, BOOKINGS, SEARCH_DEMAND_LOGS & RTU_VIDEOS.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-xs transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Analytics
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 shadow-sm rounded-2xl p-5">
          <p className="text-xs text-slate-500 font-semibold">Verified JECRC Users</p>
          <p className="text-3xl font-extrabold text-slate-900 font-mono tabular-nums mt-2">
            {data.totalVerifiedUsers}
          </p>
          <p className="text-xs text-emerald-600 font-medium mt-1">Active Roll-No records</p>
        </div>
        <div className="bg-white border border-slate-200/80 shadow-sm rounded-2xl p-5">
          <p className="text-xs text-slate-500 font-semibold">On-Time Return Rate</p>
          <p className="text-3xl font-extrabold text-emerald-600 font-mono tabular-nums mt-2">
            {data.onTimeReturnRate}%
          </p>
          <p className="text-xs text-slate-500 mt-1">Verified OTP handovers</p>
        </div>
        <div className="bg-white border border-slate-200/80 shadow-sm rounded-2xl p-5">
          <p className="text-xs text-slate-500 font-semibold">Total Student Savings</p>
          <p className="text-3xl font-extrabold text-indigo-600 font-mono tabular-nums mt-2">
            {formatCurrency(data.totalSavings)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Vs. buying new gear</p>
        </div>
        <div className="bg-white border border-slate-200/80 shadow-sm rounded-2xl p-5">
          <p className="text-xs text-slate-500 font-semibold">Unmet Demand Rate</p>
          <p className="text-3xl font-extrabold text-rose-500 font-mono tabular-nums mt-2">
            {data.zeroMatchRate}%
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {data.totalDemandQueries} logged searches
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 min-w-0">
        <section className="bg-white border border-slate-200/80 shadow-sm rounded-2xl p-4 sm:p-5 min-w-0">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Top Rental Categories & Savings (₹)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Aggregated from RENTAL_LISTINGS and BOOKINGS
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.categoryMetrics}
                margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [formatCurrency(Number(value)), 'Savings']}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="savings" radius={[8, 8, 0, 0]} maxBarSize={48}>
                  {data.categoryMetrics.map((entry, idx) => (
                    <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white border border-slate-200/80 shadow-sm rounded-2xl p-4 sm:p-5 min-w-0">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Most Upvoted RTU Subjects & Units
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              SUM(helpful_votes) grouped by subject & unit
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.topRtuSubjects.map((s) => ({
                  ...s,
                  shortName: `${s.subject} U${s.unit.replace('Unit ', '')}`,
                }))}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="shortName"
                  width={125}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [`${value} votes`, 'Helpful']}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="votes" fill="#4f46e5" radius={[0, 8, 8, 0]} barSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Tables Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 min-w-0">
        {/* Most Requested Unavailable Items */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Most Requested Unavailable Items
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Zero-match queries from SEARCH_DEMAND_LOGS — high-signal supply opportunities
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Search Query</th>
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 font-medium text-right">Requests</th>
                  <th className="py-2 font-medium text-right">Notify Me</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.mostRequestedUnavailable.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">
                      No unmet search demand logged yet.
                    </td>
                  </tr>
                ) : (
                  data.mostRequestedUnavailable.map((row) => (
                    <tr key={row.query} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-medium text-slate-900">{row.query}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{row.category}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900">
                        {row.requests}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-blue-700 font-medium">
                        {row.notifyCount}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Category Revenue Breakdown */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Category Supply & Active Revenue
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Listings inventory alongside booked rental value
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 font-medium text-right">Listings</th>
                  <th className="py-2 pr-3 font-medium text-right">Bookings</th>
                  <th className="py-2 font-medium text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.categoryMetrics.map((cat) => (
                  <tr key={cat.category} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{cat.label}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700">
                      {cat.listings}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700">
                      {cat.activeBookings}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(cat.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
