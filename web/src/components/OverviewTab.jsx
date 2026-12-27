import React, { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
} from 'recharts';
import {
  Search,
  Download,
  ChevronDown,
  ChevronRight,
  Database,
  Clock,
  ArrowUpDown,
  FileSpreadsheet,
} from 'lucide-react';
import { formatThb, formatOrig, formatMonthLabel, exportProjectsCsv } from '../utils/format';

const BAR_COLORS = [
  '#4f46e5',
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#64748b',
];

export default function OverviewTab({
  data,
  dataMode,
  nextMonthForecast,
  onExportExcel,
  exportingExcel,
}) {
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('est_thb');
  const [sortDir, setSortDir] = useState('desc');
  const [expandedKey, setExpandedKey] = useState(null);
  const [comparePrev, setComparePrev] = useState(true);
  const [showNextEst, setShowNextEst] = useState(true);

  const hasPrevData = Boolean(data.comparison?.has_prev_data);
  const showCompare = comparePrev && hasPrevData;

  const compareChartData = useMemo(() => {
    const pts = data.comparison?.daily_compare || [];
    if (!nextMonthForecast) return pts;
    return pts.map((p) => ({
      ...p,
      next_est_thb: nextMonthForecast.estDailyThb,
    }));
  }, [data.comparison, nextMonthForecast]);

  const combinedProjects = useMemo(() => {
    const base =
      dataMode === 'hybrid'
        ? [...(data.projects || []), ...(data.snapshotPendingProjects || [])]
        : [...(data.projects || [])];

    const totalThb = base.reduce((s, p) => s + p.est_thb, 0);
    return base.map((p) => ({
      ...p,
      computed_share: totalThb > 0 ? Math.round((p.est_thb / totalThb) * 1000) / 10 : 0,
    }));
  }, [data, dataMode]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return combinedProjects
      .filter((p) => {
        if (accountFilter !== 'ALL' && p.billing_account_name !== accountFilter) return false;
        if (!q) return true;
        return (
          p.project_name.toLowerCase().includes(q) ||
          p.project_id.toLowerCase().includes(q) ||
          p.billing_account_name.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const va = a[sortBy] ?? 0;
        const vb = b[sortBy] ?? 0;
        if (typeof va === 'string') {
          return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        return sortDir === 'asc' ? va - vb : vb - va;
      });
  }, [combinedProjects, search, accountFilter, sortBy, sortDir]);

  const filteredTotalThb = useMemo(
    () => filteredProjects.reduce((s, p) => s + p.est_thb, 0),
    [filteredProjects]
  );

  const filteredPrevTotalThb = useMemo(
    () => filteredProjects.reduce((s, p) => s + (Number(p.prev_est_thb) || 0), 0),
    [filteredProjects]
  );

  const filteredSharePct = useMemo(
    () =>
      Math.round(filteredProjects.reduce((s, p) => s + (Number(p.computed_share) || 0), 0) * 10) /
      10,
    [filteredProjects]
  );

  const accountNames = useMemo(() => {
    const set = new Set(combinedProjects.map((p) => p.billing_account_name));
    return Array.from(set).sort();
  }, [combinedProjects]);

  const topServices = useMemo(() => (data.services || []).slice(0, 8), [data.services]);

  function toggleSort(col) {
    if (sortBy === col) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  }

  return (
    <div className="space-y-6">
      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Daily Spend Trend */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {showCompare
                  ? `Daily Spend Comparison (${formatMonthLabel(data.month)} vs ${formatMonthLabel(data.comparison.prev_month)} • ${data.comparison.period_label})`
                  : 'Daily Spend Trend (Live BigQuery)'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  {showCompare
                    ? `Same-period comparison: ${formatThb(data.comparison.current_total_thb)} vs ${formatThb(data.comparison.prev_total_thb)} (${data.comparison.diff_thb >= 0 ? '+' : ''}${formatThb(data.comparison.diff_thb)})`
                    : `Net daily cost in THB across ${data.totals.ready_count} live BigQuery export${data.totals.ready_count === 1 ? '' : 's'} (Asia/Bangkok)`}
                </span>
                {showNextEst && nextMonthForecast && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                    Est. {nextMonthForecast.nextMonthLabel}: ~{formatThb(nextMonthForecast.estMonthlyThb)}/mo
                    <span className="font-normal text-emerald-600">
                      ({formatThb(nextMonthForecast.estDailyThb)}/day
                      {nextMonthForecast.diffPct !== null
                        ? `, ${nextMonthForecast.diffPct > 0 ? '+' : ''}${nextMonthForecast.diffPct.toFixed(1)}%`
                        : ''}
                      )
                    </span>
                  </span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {nextMonthForecast && (
                <button
                  onClick={() => setShowNextEst((v) => !v)}
                  className={`text-xs font-medium px-2.5 py-1 rounded-full border transition ${
                    showNextEst
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {showNextEst
                    ? `Est. ${nextMonthForecast.nextMonthLabel}`
                    : `Show Est. ${nextMonthForecast.nextMonthLabel}`}
                </button>
              )}
              {hasPrevData && (
                <button
                  onClick={() => setComparePrev((v) => !v)}
                  className={`text-xs font-medium px-2.5 py-1 rounded-full border transition ${
                    comparePrev
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {comparePrev ? 'Comparing Prev Month' : 'Compare Prev Month'}
                </button>
              )}
              <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Database className="w-3.5 h-3.5" />
                Live BQ
              </span>
            </div>
          </div>

          {showCompare && compareChartData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={compareChartData}
                  margin={{ top: 8, right: 12, left: 4, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="spendGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => `฿${(v / 1000).toFixed(0)}k`}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    formatter={(value, name) => [formatThb(value), name]}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="current_thb"
                    name={formatMonthLabel(data.month)}
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fill="url(#spendGradient)"
                  />
                  <Line
                    type="monotone"
                    dataKey="prev_thb"
                    name={`${formatMonthLabel(data.comparison.prev_month)} (Same Period)`}
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                  />
                  {showNextEst && nextMonthForecast && (
                    <Line
                      type="monotone"
                      dataKey="next_est_thb"
                      name={`Est. ${nextMonthForecast.nextMonthLabel} (~${formatThb(nextMonthForecast.estMonthlyThb)}/mo)`}
                      stroke="#10b981"
                      strokeWidth={2.2}
                      strokeDasharray="6 3"
                      dot={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : data.dailyTrend && data.dailyTrend.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.dailyTrend} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="spendGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => v.slice(5)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => `฿${(v / 1000).toFixed(0)}k`}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    formatter={(value) => [formatThb(value), 'Daily Net Spend']}
                    labelFormatter={(label) => `Date: ${label}`}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total_thb"
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fill="url(#spendGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-sm text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              No daily BigQuery rows found for invoice month {data.month}
            </div>
          )}
        </div>

        {/* Top GCP Services */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Top GCP Services</h2>
            <p className="text-xs text-slate-500 mt-0.5">Live BigQuery net cost by service (THB)</p>
          </div>
          {topServices.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topServices}
                  layout="vertical"
                  margin={{ top: 0, right: 16, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    tickFormatter={(v) => `฿${(v / 1000).toFixed(0)}k`}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="service"
                    width={118}
                    tick={{ fontSize: 11, fill: '#334155' }}
                    tickFormatter={(v) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value) => [formatThb(value), 'Net Cost']}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="total_thb" radius={[0, 6, 6, 0]} barSize={18}>
                    {topServices.map((_, idx) => (
                      <Cell key={idx} fill={BAR_COLORS[idx % BAR_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-sm text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              No service breakdown yet
            </div>
          )}
        </div>
      </div>

      {/* Project Breakdown Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Spend by Project ({filteredProjects.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any Live BigQuery project row to inspect its GCP service breakdown
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search project or ID..."
                className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 w-52"
              />
            </div>
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className={`text-sm border rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 ${
                accountFilter !== 'ALL'
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-800 font-medium'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <option value="ALL">All Billing Accounts</option>
              {accountNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <button
              onClick={() => exportProjectsCsv(filteredProjects, data.month, data.fx)}
              className="inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition"
            >
              <Download className="w-4 h-4" />
              CSV
            </button>
            {onExportExcel && (
              <button
                onClick={onExportExcel}
                disabled={exportingExcel}
                className="inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white transition"
              >
                <FileSpreadsheet className="w-4 h-4" />
                {exportingExcel ? 'Exporting...' : 'Excel'}
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50/80 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200/80">
                <th className="py-3 px-4 text-left font-semibold">Project</th>
                <th className="py-3 px-4 text-left font-semibold">Billing Account</th>
                <th className="py-3 px-4 text-center font-semibold">Source</th>
                <th
                  className="py-3 px-4 text-right font-semibold cursor-pointer hover:text-slate-800"
                  onClick={() => toggleSort('net_cost')}
                >
                  <span className="inline-flex items-center gap-1">
                    Net Cost (Orig)
                    <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="py-3 px-4 text-right font-semibold cursor-pointer hover:text-slate-800"
                  onClick={() => toggleSort('est_thb')}
                >
                  <span className="inline-flex items-center gap-1">
                    Est. THB
                    <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                {hasPrevData && (
                  <th className="py-3 px-4 text-right font-semibold">
                    vs {formatMonthLabel(data.comparison.prev_month)} ({data.comparison.period_label})
                  </th>
                )}
                <th className="py-3 px-4 text-right font-semibold">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProjects.map((p) => {
                const rowKey = `${p.billing_account_id}:${p.project_id}:${p.source}`;
                const hasServices = p.top_services && p.top_services.length > 0;
                const isExpanded = expandedKey === rowKey;
                return (
                  <React.Fragment key={rowKey}>
                    <tr
                      onClick={() => hasServices && setExpandedKey(isExpanded ? null : rowKey)}
                      className={`transition ${
                        hasServices ? 'cursor-pointer hover:bg-indigo-50/40' : 'hover:bg-slate-50/60'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          {hasServices ? (
                            isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-indigo-600 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            )
                          ) : (
                            <span className="w-4 shrink-0" />
                          )}
                          <div>
                            <div className="font-medium text-slate-900">{p.project_name}</div>
                            <div className="text-xs text-slate-400 font-mono">{p.project_id}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{p.billing_account_name}</td>
                      <td className="py-3 px-4 text-center">
                        {p.source === 'bigquery' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Database className="w-3 h-3" />
                            Live BQ
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-3 h-3" />
                            Dec 20 Snap
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700">
                        {formatOrig(p.net_cost, p.currency)}
                        {p.credits < 0 && (
                          <div className="text-[11px] text-emerald-600">
                            Credits: {formatOrig(p.credits, p.currency)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">
                        {formatThb(p.est_thb)}
                      </td>
                      {hasPrevData && (
                        <td className="py-3 px-4 text-right">
                          {p.prev_est_thb !== null && p.prev_est_thb !== undefined ? (
                            <div className="flex flex-col items-end">
                              <span
                                className={`text-xs font-semibold ${
                                  p.mom_diff_thb > 0 ? 'text-rose-600' : 'text-emerald-600'
                                }`}
                              >
                                {p.mom_diff_thb > 0 ? '▲' : '▼'}{' '}
                                {p.mom_diff_pct !== null
                                  ? `${p.mom_diff_pct > 0 ? '+' : ''}${p.mom_diff_pct.toFixed(1)}%`
                                  : 'New'}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400">
                                prev {formatThb(p.prev_est_thb)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      )}
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-indigo-500 rounded-full"
                              style={{ width: `${Math.min(100, p.computed_share)}%` }}
                            />
                          </div>
                          <span className="text-xs font-medium text-slate-600 w-10 text-right">
                            {p.computed_share.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && hasServices && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={hasPrevData ? 7 : 6} className="px-10 py-3">
                          <div className="text-xs font-semibold text-slate-600 mb-2">
                            Top GCP Services in {p.project_name}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                            {p.top_services.map((svc) => (
                              <div
                                key={svc.service}
                                className="bg-white border border-slate-200/80 rounded-lg px-3 py-2 flex items-center justify-between gap-2"
                              >
                                <span className="text-xs text-slate-700 truncate" title={svc.service}>
                                  {svc.service}
                                </span>
                                <span className="text-xs font-mono font-semibold text-slate-900 shrink-0">
                                  {formatThb(svc.est_thb)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {filteredProjects.length === 0 && (
                <tr>
                  <td colSpan={hasPrevData ? 7 : 6} className="py-10 text-center text-slate-400">
                    No matching projects found for {data.month}.
                  </td>
                </tr>
              )}
            </tbody>
            {filteredProjects.length > 0 && (
              <tfoot>
                <tr className="bg-slate-50 font-semibold border-t border-slate-200">
                  <td colSpan={4} className="py-3 px-4 text-slate-700">
                    Filtered Total ({filteredProjects.length} projects)
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-slate-900">
                    {formatThb(filteredTotalThb)}
                  </td>
                  {hasPrevData && (
                    <td className="py-3 px-4 text-right text-xs font-mono text-slate-500">
                      prev {formatThb(filteredPrevTotalThb)}
                    </td>
                  )}
                  <td className="py-3 px-4 text-right text-xs text-slate-500">
                    {filteredSharePct.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
