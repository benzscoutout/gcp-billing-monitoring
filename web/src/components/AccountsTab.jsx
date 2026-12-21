import React from 'react';
import { CheckCircle2, Clock, AlertTriangle, ExternalLink } from 'lucide-react';
import { formatOrig, formatThb } from '../utils/format';

export default function AccountsTab({ data }) {
  const accounts = data.accounts || [];

  return (
    <div className="space-y-4">
      <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-xl px-4 py-3 text-xs text-indigo-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="font-semibold">BigQuery Export Status:</span>{' '}
          {data.totals.ready_count} of {data.totals.total_accounts} billing accounts have populated{' '}
          <code className="bg-white/80 px-1.5 py-0.5 rounded font-mono">
            billing_export.gcp_billing_export_v1_*
          </code>{' '}
          tables. Pending accounts automatically appear here as soon as Google Cloud writes their first export (typically within 24h of enabling).
        </div>
        <span className="font-mono text-[11px] bg-white px-2 py-1 rounded-md border border-indigo-200 shrink-0">
          Quota Project: {data.quotaProject}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {accounts.map((acc) => {
          const pct = acc.budgetUsagePct || 0;
          const barColor =
            pct >= 90
              ? 'bg-rose-500'
              : pct >= 70
              ? 'bg-amber-500'
              : 'bg-emerald-500';
          const pctBadgeColor =
            pct >= 90
              ? 'text-rose-700 bg-rose-50 border-rose-200'
              : pct >= 70
              ? 'text-amber-700 bg-amber-50 border-amber-200'
              : 'text-emerald-700 bg-emerald-50 border-emerald-200';

          return (
            <div
              key={acc.id}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 flex flex-col justify-between gap-4 hover:border-indigo-300/70 transition"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900 text-base">{acc.name}</h3>
                    <div className="text-xs font-mono text-slate-400 mt-0.5">{acc.id}</div>
                  </div>
                  {acc.bqStatus === 'ready' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      BQ Live
                    </span>
                  ) : acc.bqStatus === 'pending' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                      <Clock className="w-3.5 h-3.5" />
                      Waiting BQ
                    </span>
                  ) : (
                    <span
                      title={acc.bqError || 'Error'}
                      className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 shrink-0"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      BQ Error
                    </span>
                  )}
                </div>

                {/* Spend vs Budget */}
                <div className="mt-4">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <div className="text-2xl font-bold text-slate-900 font-mono">
                        {formatThb(acc.effectiveThb)}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        {formatOrig(acc.effectiveOrig, acc.currency)}
                        {acc.bqStatus !== 'ready' && acc.snapshotDecOrig !== null && (
                          <span className="text-amber-600 ml-1">(Dec 1–20 snap)</span>
                        )}
                      </div>
                    </div>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${pctBadgeColor}`}>
                      {pct.toFixed(1)}% of budget
                    </span>
                  </div>

                  <div className="mt-3 w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Budget: <strong className="text-slate-700">{formatOrig(acc.monthlyBudget, acc.currency)}</strong>
                    </span>
                    {acc.snapshotForecastOrig ? (
                      <span>
                        Dec Forecast:{' '}
                        <strong className="text-slate-700">
                          {formatOrig(acc.snapshotForecastOrig, acc.currency)}
                        </strong>
                      </span>
                    ) : (
                      <span>Currency: {acc.currency}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span className="font-mono truncate" title={`${acc.exportProject}.${acc.dataset}`}>
                  {acc.exportProject}.{acc.dataset}
                </span>
                <a
                  href={`https://console.cloud.google.com/billing/${acc.id}/reports`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-700 font-medium shrink-0 ml-2"
                >
                  Console
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
