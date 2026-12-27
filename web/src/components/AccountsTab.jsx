import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  ExternalLink,
  Sparkles,
  Plus,
  X,
  Check,
} from 'lucide-react';
import { formatOrig, formatThb, formatMonthLabel } from '../utils/format';

export default function AccountsTab({ data, user, initialTagsByAccount, onTagsUpdated }) {
  const accounts = data.accounts || [];
  const prevLabel = data.comparison
    ? `${formatMonthLabel(data.comparison.prev_month)} (${data.comparison.period_label})`
    : null;

  const [tagsByAccount, setTagsByAccount] = useState(initialTagsByAccount || {});
  const [filterMode, setFilterMode] = useState('ALL'); // 'ALL' | 'OPTIMIZED' | 'NOT_OPTIMIZED'
  const [addingAccountId, setAddingAccountId] = useState(null);
  const [newLabel, setNewLabel] = useState('');
  const [newDetail, setNewDetail] = useState('');
  const [newSavedThb, setNewSavedThb] = useState('');
  const [saving, setSaving] = useState(false);

  const authFetch = useCallback(
    async (url, options = {}) => {
      const token = await user.getIdToken();
      return fetch(url, {
        ...options,
        headers: {
          ...(options.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
    },
    [user]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await authFetch('/api/accounts/tags');
        if (!res.ok) return;
        const json = await res.json();
        if (active && json.tagsByAccount) {
          setTagsByAccount(json.tagsByAccount);
          onTagsUpdated?.(json.tagsByAccount);
        }
      } catch {
        // ignore transient error
      }
    })();
    return () => {
      active = false;
    };
  }, [authFetch]);

  async function persistTags(nextMap) {
    try {
      setSaving(true);
      setTagsByAccount(nextMap);
      onTagsUpdated?.(nextMap);
      const res = await authFetch('/api/accounts/tags', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tagsByAccount: nextMap }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.tagsByAccount) {
          setTagsByAccount(json.tagsByAccount);
          onTagsUpdated?.(json.tagsByAccount);
        }
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleAddTag(e, accId) {
    e.preventDefault();
    const label = newLabel.trim();
    if (!label) return;
    const tag = {
      id: `opt_${Date.now()}`,
      label,
      detail: newDetail.trim(),
      savedThb: Number(newSavedThb) > 0 ? Number(newSavedThb) : 0,
      date: new Date().toISOString().slice(0, 10),
      createdBy: user?.email || '',
    };
    const existing = tagsByAccount[accId] || [];
    const nextMap = { ...tagsByAccount, [accId]: [...existing, tag] };
    await persistTags(nextMap);
    setNewLabel('');
    setNewDetail('');
    setNewSavedThb('');
    setAddingAccountId(null);
  }

  async function handleRemoveTag(accId, tagId) {
    const existing = tagsByAccount[accId] || [];
    const nextList = existing.filter((t) => t.id !== tagId);
    const nextMap = { ...tagsByAccount, [accId]: nextList };
    await persistTags(nextMap);
  }

  const optimizationSummary = useMemo(() => {
    let optimizedAccounts = 0;
    let totalTags = 0;
    let totalSavedThb = 0;
    for (const acc of accounts) {
      const list = tagsByAccount[acc.id] || [];
      if (list.length > 0) {
        optimizedAccounts += 1;
        totalTags += list.length;
        totalSavedThb += list.reduce((s, t) => s + (Number(t.savedThb) || 0), 0);
      }
    }
    return { optimizedAccounts, totalTags, totalSavedThb };
  }, [accounts, tagsByAccount]);

  const filteredAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      const hasTags = (tagsByAccount[acc.id] || []).length > 0;
      if (filterMode === 'OPTIMIZED') return hasTags;
      if (filterMode === 'NOT_OPTIMIZED') return !hasTags;
      return true;
    });
  }, [accounts, tagsByAccount, filterMode]);

  return (
    <div className="space-y-4">
      {/* Status & Optimization Summary Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            Optimized: {optimizationSummary.optimizedAccounts} / {accounts.length} accounts (
            {optimizationSummary.totalTags} tags)
          </span>
          {optimizationSummary.totalSavedThb > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-semibold font-mono">
              Est. Saved ~{formatThb(optimizationSummary.totalSavedThb)}/mo
            </span>
          )}
          <span className="text-slate-500">
            BQ Exports: <strong className="text-slate-700">{data.totals.ready_count}/{data.totals.total_accounts}</strong> Live
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-medium">
            {[
              { id: 'ALL', label: `All (${accounts.length})` },
              { id: 'OPTIMIZED', label: `Optimized (${optimizationSummary.optimizedAccounts})` },
              {
                id: 'NOT_OPTIMIZED',
                label: `Not Optimized (${accounts.length - optimizationSummary.optimizedAccounts})`,
              },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilterMode(f.id)}
                className={`px-2.5 py-1 rounded-md transition ${
                  filterMode === f.id
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="font-mono text-[11px] bg-slate-50 text-slate-600 px-2 py-1 rounded-md border border-slate-200 shrink-0">
            Quota: {data.quotaProject}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {filteredAccounts.map((acc) => {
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

          const accTags = tagsByAccount[acc.id] || [];
          const isAdding = addingAccountId === acc.id;

          return (
            <div
              key={acc.id}
              className={`bg-white rounded-2xl border shadow-sm p-5 flex flex-col justify-between gap-4 transition ${
                accTags.length > 0
                  ? 'border-emerald-300/90 ring-1 ring-emerald-500/10'
                  : 'border-slate-200/80 hover:border-indigo-300/70'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="font-semibold text-slate-900 text-base">{acc.name}</h3>
                      {accTags.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                          <Sparkles className="w-2.5 h-2.5" />
                          Optimized
                        </span>
                      )}
                    </div>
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

                  {/* Same-period MoM Comparison */}
                  {prevLabel && (
                    <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                      <span className="text-slate-500">vs {prevLabel}</span>
                      {acc.prevNetThb !== null && acc.prevNetThb !== undefined ? (
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-slate-500">
                            {formatThb(acc.prevNetThb)}
                          </span>
                          {acc.momDiffPct !== null && (
                            <span
                              className={`font-semibold px-1.5 py-0.5 rounded-md text-[11px] ${
                                acc.momDiffThb > 0
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {acc.momDiffThb > 0 ? '▲' : '▼'}{' '}
                              {acc.momDiffPct > 0 ? '+' : ''}
                              {acc.momDiffPct.toFixed(1)}%
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">No BQ history</span>
                      )}
                    </div>
                  )}

                  {/* Optimization Tag Chips */}
                  <div className="mt-3 pt-2.5 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {accTags.map((tag) => (
                        <span
                          key={tag.id}
                          title={`${tag.detail || tag.label}${tag.date ? ` (${tag.date})` : ''}`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 max-w-full"
                        >
                          <Check className="w-3 h-3 text-teal-600 shrink-0" />
                          <span className="truncate">{tag.label}</span>
                          {tag.savedThb > 0 && (
                            <span className="font-mono text-[10px] text-teal-700 font-semibold shrink-0">
                              (-฿{tag.savedThb.toLocaleString('en-US')})
                            </span>
                          )}
                          <button
                            onClick={() => handleRemoveTag(acc.id, tag.id)}
                            disabled={saving}
                            title="Remove tag"
                            className="text-teal-500 hover:text-rose-600 ml-0.5 shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}

                      {!isAdding && (
                        <button
                          onClick={() => {
                            setAddingAccountId(acc.id);
                            setNewLabel('');
                            setNewDetail('');
                            setNewSavedThb('');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-dashed border-slate-300 text-slate-500 hover:border-indigo-400 hover:text-indigo-600 hover:bg-indigo-50/40 transition"
                        >
                          <Plus className="w-3 h-3" />
                          Add Optimized Tag
                        </button>
                      )}
                    </div>

                    {isAdding && (
                      <form
                        onSubmit={(e) => handleAddTag(e, acc.id)}
                        className="mt-2 p-2.5 rounded-xl bg-slate-50 border border-indigo-200 space-y-2"
                      >
                        <input
                          type="text"
                          value={newLabel}
                          onChange={(e) => setNewLabel(e.target.value)}
                          placeholder="e.g. phonesure-test: ปิด Cloud SQL"
                          autoFocus
                          className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                        />
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            value={newSavedThb}
                            onChange={(e) => setNewSavedThb(e.target.value)}
                            placeholder="ประหยัด ฿/เดือน"
                            className="w-28 text-xs bg-white border border-slate-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                          />
                          <input
                            type="text"
                            value={newDetail}
                            onChange={(e) => setNewDetail(e.target.value)}
                            placeholder="รายละเอียดเพิ่มเติม (ไม่บังคับ)"
                            className="flex-1 text-xs bg-white border border-slate-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAddingAccountId(null)}
                            className="text-xs px-2.5 py-1 rounded-md text-slate-500 hover:text-slate-700"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={saving || !newLabel.trim()}
                            className="text-xs px-3 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold"
                          >
                            Save Tag
                          </button>
                        </div>
                      </form>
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
