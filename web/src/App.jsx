import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Activity,
  RefreshCw,
  DollarSign,
  ShieldAlert,
  Database,
  TrendingUp,
  Layers,
  CreditCard,
  BarChart3,
  LogOut,
  FileSpreadsheet,
  Sparkles,
} from 'lucide-react';
import { auth, logout } from './firebase';
import LoginScreen from './components/LoginScreen';
import OverviewTab from './components/OverviewTab';
import AccountsTab from './components/AccountsTab';
import KtcTab from './components/KtcTab';
import { formatThb, formatMonthLabel, getMonthOptions } from './utils/format';

function getDefaultMonth() {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [accessDeniedMsg, setAccessDeniedMsg] = useState(null);

  const [month, setMonth] = useState(getDefaultMonth);
  const [fx, setFx] = useState('34.72');
  const [activeTab, setActiveTab] = useState('overview');
  const [dataMode, setDataMode] = useState('hybrid');
  const [data, setData] = useState(null);
  const [tagsByAccount, setTagsByAccount] = useState({});
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [error, setError] = useState(null);

  const monthOptions = useMemo(() => getMonthOptions(), []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      setAccessDeniedMsg(null);
      if (!u) {
        setData(null);
        setError(null);
      }
    });
    return () => unsub();
  }, []);

  const fetchBilling = useCallback(
    async (forceRefresh = false) => {
      if (!user) return;
      try {
        if (forceRefresh) setRefreshing(true);
        else setLoading(true);
        setError(null);
        setAccessDeniedMsg(null);

        const idToken = await user.getIdToken(forceRefresh);
        const fxNum = Number(fx) > 0 ? Number(fx) : 34.72;
        const params = new URLSearchParams({
          month,
          fx: String(fxNum),
          ...(forceRefresh ? { refresh: '1' } : {}),
        });

        const [res, tagsRes] = await Promise.all([
          fetch(`/api/billing?${params.toString()}`, {
            headers: { Authorization: `Bearer ${idToken}` },
          }),
          fetch('/api/accounts/tags', {
            headers: { Authorization: `Bearer ${idToken}` },
          }).catch(() => null),
        ]);

        if (tagsRes && tagsRes.ok) {
          const tagsJson = await tagsRes.json().catch(() => null);
          if (tagsJson?.tagsByAccount) setTagsByAccount(tagsJson.tagsByAccount);
        }

        if (res.status === 401 || res.status === 403) {
          const body = await res.json().catch(() => ({}));
          setAccessDeniedMsg(body.error || 'Access denied for this account.');
          setData(null);
          return;
        }

        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `API Error (${res.status})`);
        }
        const json = await res.json();
        setData(json);
      } catch (err) {
        setError(err.message || 'Failed to load billing data');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, month, fx]
  );

  const handleExportBillingExcel = useCallback(async () => {
    if (!user) return;
    try {
      setExportingExcel(true);
      const token = await user.getIdToken();
      const fxNum = Number(fx) > 0 ? Number(fx) : 34.72;
      const params = new URLSearchParams({
        month,
        fx: String(fxNum),
        mode: dataMode,
      });
      const res = await fetch(`/api/export/excel?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to export Excel');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `GCP_Billing_Monitor_${month}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Excel export failed');
    } finally {
      setExportingExcel(false);
    }
  }, [user, month, fx, dataMode]);

  useEffect(() => {
    if (user) {
      fetchBilling(false);
    }
  }, [user, fetchBilling]);

  const displayedTotalThb = useMemo(() => {
    if (!data) return 0;
    return dataMode === 'hybrid' ? data.totals.hybrid_total_thb : data.totals.live_total_thb;
  }, [data, dataMode]);

  const budgetPct = useMemo(() => {
    if (!data || !data.totals.total_budget_thb) return 0;
    return Math.round((displayedTotalThb / data.totals.total_budget_thb) * 1000) / 10;
  }, [data, displayedTotalThb]);

  const topDriver = useMemo(() => {
    if (!data) return null;
    const list =
      dataMode === 'hybrid'
        ? [...(data.projects || []), ...(data.snapshotPendingProjects || [])]
        : [...(data.projects || [])];
    list.sort((a, b) => b.est_thb - a.est_thb);
    return list[0] || null;
  }, [data, dataMode]);

  // Next Month Estimate: latest 3 completed full days run-rate minus very recent optimizations (last 2 days not yet fully reflected in BQ)
  const nextMonthForecast = useMemo(() => {
    if (!data?.comparison?.daily_compare?.length) return null;
    const pts = data.comparison.daily_compare;
    const nonZero = pts.filter((p) => p.current_thb > 0);
    if (nonZero.length < 2) return null;

    const last = nonZero[nonZero.length - 1];
    const prev = nonZero[nonZero.length - 2];
    const completed =
      last.current_thb < prev.current_thb * 0.6 ? nonZero.slice(0, -1) : nonZero;
    if (completed.length === 0) return null;

    // Latest 3 completed full days (reflects optimizations already live in BQ)
    const recentWindow = completed.slice(-3);
    const rawDailyAvg =
      recentWindow.reduce((s, p) => s + p.current_thb, 0) / recentWindow.length;

    // Next calendar month info
    const y = Number(data.month.slice(0, 4));
    const m = Number(data.month.slice(4, 6));
    const nextDate = new Date(y, m, 1);
    const nextMonthCode = `${nextDate.getFullYear()}${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
    const daysInNextMonth = new Date(nextDate.getFullYear(), nextDate.getMonth() + 1, 0).getDate();

    // Only subtract brand-new optimizations (last 2 days) not yet fully reflected in the 3-day BQ window (avoids double-counting older opts)
    const cutoffRecentDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    let pendingOptMonthlyThb = 0;
    let pendingOptCount = 0;
    for (const list of Object.values(tagsByAccount || {})) {
      for (const t of list || []) {
        if (t.date && t.date >= cutoffRecentDate && Number(t.savedThb) > 0) {
          pendingOptMonthlyThb += Number(t.savedThb);
          pendingOptCount += 1;
        }
      }
    }

    const pendingOptDailyThb = pendingOptMonthlyThb / daysInNextMonth;
    const estDailyThb = Math.max(0, Math.round((rawDailyAvg - pendingOptDailyThb) * 100) / 100);
    const estMonthlyThb = Math.round(estDailyThb * daysInNextMonth * 100) / 100;

    // Compare against current month's full completed-days pace
    const curAvgDaily =
      completed.reduce((s, p) => s + p.current_thb, 0) / Math.max(1, completed.length);
    const curProjectedMonthly = Math.round(curAvgDaily * daysInNextMonth * 100) / 100;
    const diffPct =
      curProjectedMonthly > 0
        ? Math.round(((estMonthlyThb - curProjectedMonthly) / curProjectedMonthly) * 1000) / 10
        : null;

    return {
      nextMonthCode,
      nextMonthLabel: formatMonthLabel(nextMonthCode),
      daysInNextMonth,
      windowDays: recentWindow.length,
      rawDailyAvg: Math.round(rawDailyAvg * 100) / 100,
      pendingOptMonthlyThb: Math.round(pendingOptMonthlyThb * 100) / 100,
      pendingOptCount,
      estDailyThb,
      estMonthlyThb,
      curProjectedMonthly,
      diffPct,
    };
  }, [data, tagsByAccount]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <RefreshCw className="w-4 h-4 animate-spin text-indigo-600" />
          Checking authentication...
        </div>
      </div>
    );
  }

  if (!user || accessDeniedMsg) {
    return (
      <LoginScreen
        unauthorizedUser={accessDeniedMsg ? user : null}
        authError={accessDeniedMsg}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="w-full max-w-7xl min-[1440px]:max-w-none mx-auto px-4 sm:px-6 lg:px-8 min-[1440px]:px-10 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-sm">
                <Activity className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                    GCP Billing Monitor
                  </h1>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                    scoutout.net
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  12 Active Billing Accounts • ScoutOut & PhoneNow
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Month selector */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <span className="text-xs text-slate-500">Month</span>
              <select
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="text-sm font-medium bg-transparent text-slate-800 focus:outline-none"
              >
                {monthOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label} ({o.value})
                  </option>
                ))}
              </select>
            </div>

            {/* FX Rate */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <span className="text-xs text-slate-500">USD/THB</span>
              <input
                type="number"
                step="0.01"
                value={fx}
                onChange={(e) => setFx(e.target.value)}
                className="w-16 text-sm font-mono font-medium bg-transparent text-slate-800 focus:outline-none text-right"
              />
            </div>

            {/* Data Mode Toggle */}
            {month === '202612' && (
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100 text-xs font-medium">
                <button
                  onClick={() => setDataMode('hybrid')}
                  className={`px-2.5 py-1 rounded-md transition ${
                    dataMode === 'hybrid'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hybrid
                </button>
                <button
                  onClick={() => setDataMode('live')}
                  className={`px-2.5 py-1 rounded-md transition ${
                    dataMode === 'live'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Live BQ Only
                </button>
              </div>
            )}

            <button
              onClick={handleExportBillingExcel}
              disabled={exportingExcel || !data}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium shadow-sm transition"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exportingExcel ? 'Exporting...' : 'Excel'}
            </button>

            <button
              onClick={() => fetchBilling(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-medium shadow-sm transition"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            {/* User profile & sign out */}
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              {user.photoURL && (
                <img
                  src={user.photoURL}
                  alt={user.email}
                  className="w-7 h-7 rounded-full border border-slate-200"
                  referrerPolicy="no-referrer"
                />
              )}
              <span className="text-xs font-medium text-slate-600 hidden sm:inline max-w-[140px] truncate">
                {user.email}
              </span>
              <button
                onClick={() => logout()}
                title="Sign out"
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="w-full max-w-7xl min-[1440px]:max-w-none mx-auto px-4 sm:px-6 lg:px-8 min-[1440px]:px-10 py-6 space-y-6">
        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 text-sm flex items-center justify-between">
            <span>
              <strong>Error:</strong> {error}
            </span>
            <button
              onClick={() => fetchBilling(true)}
              className="text-xs font-semibold underline hover:text-rose-950"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-32 bg-white rounded-2xl border border-slate-200/80 animate-pulse p-5"
              />
            ))}
          </div>
        ) : (
          data && (
            <>
              {/* KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                    <span>
                      {dataMode === 'hybrid' && month === '202612'
                        ? `Total Est. Spend (${formatMonthLabel(month)})`
                        : `Live BQ Spend (${formatMonthLabel(month)})`}
                    </span>
                    <DollarSign className="w-4 h-4 text-indigo-500" />
                  </div>
                  <div className="mt-2 text-2xl font-bold font-mono text-slate-900">
                    {formatThb(displayedTotalThb)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>
                      Live BQ:{' '}
                      <span className="font-mono font-medium text-emerald-700">
                        {formatThb(data.totals.live_total_thb)}
                      </span>
                    </span>
                    {data.comparison?.has_prev_data && data.comparison.diff_pct !== null && (
                      <span
                        title={`vs ${formatMonthLabel(data.comparison.prev_month)} (${data.comparison.period_label}): ${formatThb(data.comparison.prev_total_thb)}`}
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-md font-semibold text-[11px] ${
                          data.comparison.diff_thb > 0
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {data.comparison.diff_thb > 0 ? '▲' : '▼'}{' '}
                        {data.comparison.diff_pct > 0 ? '+' : ''}
                        {data.comparison.diff_pct.toFixed(1)}% vs{' '}
                        {formatMonthLabel(data.comparison.prev_month)} ({data.comparison.period_label})
                      </span>
                    )}
                  </div>
                </div>

                {/* Next Month Estimate Total Cost */}
                <div className="bg-gradient-to-br from-emerald-50/70 to-white rounded-2xl border border-emerald-200/90 shadow-sm p-5">
                  <div className="flex items-center justify-between text-emerald-800 text-xs font-semibold">
                    <span>
                      Next Month Est. ({nextMonthForecast ? nextMonthForecast.nextMonthLabel : '—'})
                    </span>
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                  </div>
                  {nextMonthForecast ? (
                    <>
                      <div className="mt-2 text-2xl font-bold font-mono text-emerald-950">
                        {formatThb(nextMonthForecast.estMonthlyThb)}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                        <span className="font-mono">
                          ~{formatThb(nextMonthForecast.estDailyThb)}/day
                        </span>
                        {nextMonthForecast.diffPct !== null && (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md font-semibold text-[11px] ${
                              nextMonthForecast.diffPct <= 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {nextMonthForecast.diffPct <= 0 ? '▼' : '▲'}{' '}
                            {nextMonthForecast.diffPct > 0 ? '+' : ''}
                            {nextMonthForecast.diffPct.toFixed(1)}% vs {formatMonthLabel(month)} pace
                          </span>
                        )}
                      </div>
                      {nextMonthForecast.pendingOptMonthlyThb > 0 && (
                        <div className="mt-1 text-[11px] text-emerald-700">
                          Incl. recent opts (-{formatThb(nextMonthForecast.pendingOptMonthlyThb)}/mo)
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="mt-2 text-sm text-slate-400">Insufficient data</div>
                  )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                    <span>Monthly Budget Utilization</span>
                    <ShieldAlert className="w-4 h-4 text-amber-500" />
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-2xl font-bold font-mono text-slate-900">
                      {budgetPct.toFixed(1)}%
                    </span>
                    <span className="text-xs text-slate-500 font-mono">
                      / {formatThb(data.totals.total_budget_thb)}
                    </span>
                  </div>
                  <div className="mt-2.5 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        budgetPct >= 85
                          ? 'bg-rose-500'
                          : budgetPct >= 60
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, budgetPct)}%` }}
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                    <span>BigQuery Export Readiness</span>
                    <Database className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-2xl font-bold font-mono text-slate-900">
                      {data.totals.ready_count} / {data.totals.total_accounts}
                    </span>
                    <span className="text-xs text-emerald-700 font-medium">Live</span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500">
                    {data.totals.pending_count > 0
                      ? `${data.totals.pending_count} waiting for first BQ export`
                      : 'All billing accounts streaming live'}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
                  <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                    <span>Top Cost Driver</span>
                    <TrendingUp className="w-4 h-4 text-rose-500" />
                  </div>
                  {topDriver ? (
                    <>
                      <div
                        className="mt-2 text-lg font-bold text-slate-900 truncate"
                        title={topDriver.project_name}
                      >
                        {topDriver.project_name}
                      </div>
                      <div className="mt-1 text-xs text-slate-500 font-mono">
                        {formatThb(topDriver.est_thb)} •{' '}
                        {displayedTotalThb > 0
                          ? `${((topDriver.est_thb / displayedTotalThb) * 100).toFixed(1)}%`
                          : '0%'}
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 text-sm text-slate-400">No spend recorded</div>
                  )}
                </div>
              </div>

              {/* Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
                <nav className="flex items-center gap-1 -mb-px">
                  {[
                    { id: 'overview', label: 'Overview & Projects', icon: BarChart3 },
                    { id: 'accounts', label: 'Billing Accounts (12)', icon: Layers },
                    { id: 'ktc', label: 'KTC Statements', icon: CreditCard },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition ${
                          active
                            ? 'border-indigo-600 text-indigo-600'
                            : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {tab.label}
                      </button>
                    );
                  })}
                </nav>
                <div className="text-xs text-slate-400 pb-2">
                  Updated: {new Date(data.fetchedAt).toLocaleString('th-TH')}
                  {data.cached ? ' (cached)' : ' (fresh)'}
                </div>
              </div>

              {/* Tab Content */}
              {activeTab === 'overview' && (
                <OverviewTab
                  data={data}
                  dataMode={dataMode}
                  nextMonthForecast={nextMonthForecast}
                  onExportExcel={handleExportBillingExcel}
                  exportingExcel={exportingExcel}
                />
              )}
              {activeTab === 'accounts' && (
                <AccountsTab
                  data={data}
                  user={user}
                  initialTagsByAccount={tagsByAccount}
                  onTagsUpdated={setTagsByAccount}
                />
              )}
              {activeTab === 'ktc' && <KtcTab user={user} defaultMonth={month} />}
            </>
          )
        )}
      </main>
    </div>
  );
}
