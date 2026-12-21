import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import {
  CreditCard,
  Search,
  Upload,
  FileSpreadsheet,
  FileText,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Lock,
  X,
  Download,
  FolderPlus,
  Tag,
  Tags,
  FileDown,
} from 'lucide-react';
import { formatThb, formatOrig, formatMonthLabel, getMonthOptions } from '../utils/format';

const GROUP_COLORS = [
  '#4f46e5', // Indigo
  '#0ea5e9', // Sky
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#8b5cf6', // Violet
  '#ef4444', // Red
  '#14b8a6', // Teal
];

function exportKtcCsv(rows, month) {
  const headers = [
    'Category',
    'Custom Group',
    'Trans Date',
    'Group / Account',
    'Project / Service',
    'Currency',
    'Orig Amount',
    'KTC Amount (THB)',
    'Notes',
  ];
  const csvRows = rows.map((r) => [
    r.category,
    r.customGroupName || 'Ungrouped',
    r.trans_date || '',
    r.billing_account_name,
    r.project_name,
    r.currency,
    r.billed_orig,
    r.ktc_thb,
    r.notes || '',
  ]);
  const csv = [headers, ...csvRows]
    .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ktc-statement-${month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function KtcTab({ user, defaultMonth }) {
  const [monthsList, setMonthsList] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth || '202612');
  const [statement, setStatement] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [groupFilter, setGroupFilter] = useState('ALL');
  const [customGroupFilter, setCustomGroupFilter] = useState('ALL');
  const [chartMode, setChartMode] = useState('category'); // 'category' | 'custom'
  const [search, setSearch] = useState('');

  // Custom groups state
  const [customGroups, setCustomGroups] = useState([]);
  const [selectedNames, setSelectedNames] = useState(new Set());
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(GROUP_COLORS[0]);
  const [savingGroups, setSavingGroups] = useState(false);

  // Upload panel state
  const [showUpload, setShowUpload] = useState(false);
  const [uploadMonth, setUploadMonth] = useState(defaultMonth || '202612');
  const [uploadFile, setUploadFile] = useState(null);
  const [pdfPassword, setPdfPassword] = useState('');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [uploadSuccess, setUploadSuccess] = useState(null);
  const fileInputRef = useRef(null);
  const summarySectionRef = useRef(null);

  const monthOptions = useMemo(() => {
    const base = getMonthOptions();
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nextVal = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}`;
    return [{ value: nextVal, label: formatMonthLabel(nextVal) }, ...base];
  }, []);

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

  const loadMonths = useCallback(async () => {
    const res = await authFetch('/api/ktc/months');
    if (!res.ok) throw new Error('Failed to load KTC months');
    const json = await res.json();
    setMonthsList(json.months || []);
    return json.months || [];
  }, [authFetch]);

  const loadCustomGroups = useCallback(async () => {
    const res = await authFetch('/api/ktc/groups');
    if (!res.ok) return;
    const json = await res.json();
    const list = json.groups || [];
    setCustomGroups(list);
    if (list.length > 0) {
      setChartMode('custom');
    }
  }, [authFetch]);

  const saveCustomGroups = useCallback(
    async (nextGroups) => {
      try {
        setSavingGroups(true);
        const res = await authFetch('/api/ktc/groups', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groups: nextGroups }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Failed to save groups');
        }
        const json = await res.json();
        setCustomGroups(json.groups || []);
      } catch (err) {
        setError(err.message || 'Failed to save groups');
      } finally {
        setSavingGroups(false);
      }
    },
    [authFetch]
  );

  const loadStatement = useCallback(
    async (m) => {
      try {
        setLoading(true);
        setError(null);
        setSelectedNames(new Set());
        const res = await authFetch(`/api/ktc/${m}`);
        if (res.status === 404) {
          setStatement(null);
          return;
        }
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Failed to load KTC statement');
        }
        const json = await res.json();
        setStatement(json);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [list] = await Promise.all([loadMonths(), loadCustomGroups()]);
        if (!active) return;
        const initial = list.some((x) => x.month === selectedMonth)
          ? selectedMonth
          : list[0]?.month || '202612';
        setSelectedMonth(initial);
        await loadStatement(initial);
      } catch (err) {
        if (active) {
          setError(err.message);
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loadMonths, loadCustomGroups]);

  async function handleSelectMonth(m) {
    setSelectedMonth(m);
    setUploadMonth(m);
    setCustomGroupFilter('ALL');
    await loadStatement(m);
  }

  async function handleUploadSubmit(e) {
    e.preventDefault();
    if (!uploadFile) {
      setUploadError('Please choose a KTC statement file (.pdf, .xlsx, .xls, or .csv).');
      return;
    }
    try {
      setUploading(true);
      setUploadError(null);
      setUploadSuccess(null);

      const formData = new FormData();
      formData.append('month', uploadMonth);
      formData.append('file', uploadFile);
      if (pdfPassword.trim()) formData.append('password', pdfPassword.trim());
      if (uploadNotes.trim()) formData.append('notes', uploadNotes.trim());

      const res = await authFetch('/api/ktc/upload', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Upload failed (${res.status})`);

      setStatement(json);
      setSelectedMonth(uploadMonth);
      setUploadSuccess(
        `Uploaded ${json.filename} for ${formatMonthLabel(uploadMonth)} (${json.items_count} transactions, total ${formatThb(json.grand_total_thb)})`
      );
      setUploadFile(null);
      setPdfPassword('');
      setUploadNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadMonths();
      setShowUpload(false);
    } catch (err) {
      setUploadError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleExportSummaryPdf() {
    if (!summarySectionRef.current || !statement) return;
    try {
      setExportingPdf(true);
      const el = summarySectionRef.current;
      const pad = 16;
      const captureWidth = el.scrollWidth + pad * 2;
      const captureHeight = el.scrollHeight + pad * 2;
      const dataUrl = await toPng(el, {
        pixelRatio: 2,
        width: captureWidth,
        height: captureHeight,
        backgroundColor: '#f8fafc',
        style: {
          padding: `${pad}px`,
          margin: '0',
          width: `${captureWidth}px`,
          height: `${captureHeight}px`,
          boxSizing: 'border-box',
          overflow: 'visible',
        },
        filter: (node) => !(node instanceof HTMLElement && node.dataset?.exportHide === 'true'),
      });

      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = dataUrl;
      });

      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 10;

      // Header
      pdf.setFontSize(13);
      pdf.setTextColor(15, 23, 42);
      pdf.text(
        `KTC Expense Summary — ${formatMonthLabel(statement.month)} (${statement.month})`,
        margin,
        12
      );
      pdf.setFontSize(8.5);
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        `ScoutOut & PhoneNow • Generated ${new Date().toLocaleString('en-GB')}`,
        margin,
        17
      );

      // Fit image within remaining A4 landscape area
      const topOffset = 22;
      const availW = pageW - margin * 2;
      const availH = pageH - topOffset - margin;
      const imgRatio = img.width / img.height;
      let drawW = availW;
      let drawH = drawW / imgRatio;
      if (drawH > availH) {
        drawH = availH;
        drawW = drawH * imgRatio;
      }
      const x = margin + (availW - drawW) / 2;
      pdf.addImage(dataUrl, 'PNG', x, topOffset, drawW, drawH, undefined, 'FAST');
      pdf.save(`KTC_Summary_${statement.month}.pdf`);
    } catch (err) {
      setError(err?.message || 'Failed to export PDF');
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleExportKtcExcel() {
    if (!statement) return;
    try {
      setExportingExcel(true);
      const res = await authFetch(`/api/ktc/${statement.month}/excel`);
      if (!res.ok) throw new Error('Failed to export KTC Excel');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KTC_Statement_${statement.month}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Excel export failed');
    } finally {
      setExportingExcel(false);
    }
  }

  async function handleDeleteMonth(m) {
    if (!window.confirm(`Delete uploaded KTC statement for ${formatMonthLabel(m)} (${m})?`)) return;
    try {
      const res = await authFetch(`/api/ktc/${m}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Delete failed');
      }
      const list = await loadMonths();
      const next = list[0]?.month || '202612';
      setSelectedMonth(next);
      await loadStatement(next);
    } catch (err) {
      setError(err.message);
    }
  }

  // Lookup map: normalized project_name -> group object
  const itemToGroupMap = useMemo(() => {
    const map = new Map();
    for (const g of customGroups) {
      for (const name of g.items || []) {
        map.set(name.toLowerCase(), g);
      }
    }
    return map;
  }, [customGroups]);

  const gcpItems = statement?.ktc_gcp || [];
  const nonGcpItems = statement?.ktc_non_gcp || [];
  const gcpTotal = statement?.gcp_total_thb ?? gcpItems.reduce((s, x) => s + x.ktc_thb, 0);
  const nonGcpTotal = statement?.non_gcp_total_thb ?? nonGcpItems.reduce((s, x) => s + x.ktc_thb, 0);
  const grandTotal = statement?.grand_total_thb ?? gcpTotal + nonGcpTotal;

  const enrichedAllRows = useMemo(() => {
    return [
      ...gcpItems.map((x) => ({ ...x, category: 'GCP' })),
      ...nonGcpItems.map((x) => ({ ...x, category: 'Non-GCP' })),
    ].map((r) => {
      const grp = itemToGroupMap.get(String(r.project_name || '').trim().toLowerCase()) || null;
      return {
        ...r,
        customGroupId: grp?.id || 'UNGROUPED',
        customGroupName: grp?.name || null,
        customGroupColor: grp?.color || null,
      };
    });
  }, [gcpItems, nonGcpItems, itemToGroupMap]);

  // Summary by custom group
  const customGroupBreakdown = useMemo(() => {
    const totals = new Map();
    for (const g of customGroups) {
      totals.set(g.id, {
        id: g.id,
        name: g.name,
        color: g.color,
        total_thb: 0,
        count: 0,
      });
    }
    let ungroupedTotal = 0;
    let ungroupedCount = 0;

    for (const r of enrichedAllRows) {
      if (r.customGroupId !== 'UNGROUPED' && totals.has(r.customGroupId)) {
        const entry = totals.get(r.customGroupId);
        entry.total_thb += Number(r.ktc_thb) || 0;
        entry.count += 1;
      } else {
        ungroupedTotal += Number(r.ktc_thb) || 0;
        ungroupedCount += 1;
      }
    }

    const list = Array.from(totals.values()).map((x) => ({
      ...x,
      total_thb: Math.round(x.total_thb * 100) / 100,
    }));
    list.sort((a, b) => b.total_thb - a.total_thb);

    if (ungroupedCount > 0) {
      list.push({
        id: 'UNGROUPED',
        name: 'Ungrouped',
        color: '#94a3b8',
        total_thb: Math.round(ungroupedTotal * 100) / 100,
        count: ungroupedCount,
      });
    }
    return list;
  }, [customGroups, enrichedAllRows]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedAllRows
      .filter((r) => {
        if (groupFilter !== 'ALL' && r.category !== groupFilter) return false;
        if (customGroupFilter !== 'ALL' && r.customGroupId !== customGroupFilter) return false;
        if (!q) return true;
        return (
          String(r.project_name || '').toLowerCase().includes(q) ||
          String(r.billing_account_name || '').toLowerCase().includes(q) ||
          String(r.customGroupName || '').toLowerCase().includes(q) ||
          String(r.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.ktc_thb - a.ktc_thb);
  }, [enrichedAllRows, groupFilter, customGroupFilter, search]);

  const filteredSumThb = useMemo(
    () => Math.round(rows.reduce((s, r) => s + (Number(r.ktc_thb) || 0), 0) * 100) / 100,
    [rows]
  );

  const pieData = useMemo(() => {
    if (chartMode === 'custom' && customGroups.length > 0) {
      return customGroupBreakdown
        .filter((g) => g.total_thb > 0)
        .map((g) => ({ name: g.name, value: g.total_thb, color: g.color }));
    }
    return [
      { name: 'Google Cloud (GCP)', value: Math.round(gcpTotal * 100) / 100, color: '#4f46e5' },
      { name: 'Non-GCP AI & SaaS', value: Math.round(nonGcpTotal * 100) / 100, color: '#f59e0b' },
    ];
  }, [chartMode, customGroups.length, customGroupBreakdown, gcpTotal, nonGcpTotal]);

  // Selection helpers
  const visibleProjectNames = useMemo(
    () => Array.from(new Set(rows.map((r) => String(r.project_name || '').trim()).filter(Boolean))),
    [rows]
  );

  const allVisibleSelected =
    visibleProjectNames.length > 0 && visibleProjectNames.every((n) => selectedNames.has(n));

  function toggleSelectName(name) {
    setSelectedNames((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      setSelectedNames((prev) => {
        const next = new Set(prev);
        visibleProjectNames.forEach((n) => next.delete(n));
        return next;
      });
    } else {
      setSelectedNames((prev) => {
        const next = new Set(prev);
        visibleProjectNames.forEach((n) => next.add(n));
        return next;
      });
    }
  }

  async function handleCreateGroupAndAssign(e) {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed || selectedNames.size === 0) return;

    const chosen = Array.from(selectedNames);
    const chosenLower = new Set(chosen.map((s) => s.toLowerCase()));

    // Remove chosen items from any existing group first
    const cleaned = customGroups.map((g) => ({
      ...g,
      items: (g.items || []).filter((item) => !chosenLower.has(item.toLowerCase())),
    }));

    const newGrp = {
      id: `grp_${Date.now()}`,
      name: trimmed,
      color: newGroupColor,
      items: chosen,
    };

    const nextGroups = [...cleaned, newGrp];
    await saveCustomGroups(nextGroups);
    setNewGroupName('');
    setNewGroupColor(GROUP_COLORS[nextGroups.length % GROUP_COLORS.length]);
    setSelectedNames(new Set());
    setChartMode('custom');
  }

  async function handleAssignToExistingGroup(targetGroupId) {
    if (!targetGroupId || selectedNames.size === 0) return;
    const chosen = Array.from(selectedNames);
    const chosenLower = new Set(chosen.map((s) => s.toLowerCase()));

    const nextGroups = customGroups.map((g) => {
      const withoutChosen = (g.items || []).filter((item) => !chosenLower.has(item.toLowerCase()));
      if (g.id === targetGroupId) {
        return { ...g, items: [...withoutChosen, ...chosen] };
      }
      return { ...g, items: withoutChosen };
    });

    await saveCustomGroups(nextGroups);
    setSelectedNames(new Set());
    setChartMode('custom');
  }

  async function handleUnassignSelected() {
    if (selectedNames.size === 0) return;
    const chosenLower = new Set(Array.from(selectedNames).map((s) => s.toLowerCase()));
    const nextGroups = customGroups.map((g) => ({
      ...g,
      items: (g.items || []).filter((item) => !chosenLower.has(item.toLowerCase())),
    }));
    await saveCustomGroups(nextGroups);
    setSelectedNames(new Set());
  }

  async function handleDeleteCustomGroup(groupId, groupName) {
    if (!window.confirm(`Delete custom group "${groupName}"? Items will return to Ungrouped.`)) {
      return;
    }
    const nextGroups = customGroups.filter((g) => g.id !== groupId);
    if (customGroupFilter === groupId) setCustomGroupFilter('ALL');
    await saveCustomGroups(nextGroups);
    if (nextGroups.length === 0) setChartMode('category');
  }

  return (
    <div className="space-y-6">
      {/* Month Bar & Upload Button */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider mr-1">
            KTC Months:
          </span>
          {monthsList.map((m) => (
            <button
              key={m.month}
              onClick={() => handleSelectMonth(m.month)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                selectedMonth === m.month
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {formatMonthLabel(m.month)} ({m.month})
              {m.source === 'uploaded' && (
                <span className="ml-1.5 opacity-80">• {formatThb(m.grand_total_thb)}</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {statement && (
            <button
              onClick={handleExportSummaryPdf}
              disabled={exportingPdf}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition"
            >
              <FileDown className="w-4 h-4" />
              {exportingPdf ? 'Exporting PDF...' : 'Export Summary PDF'}
            </button>
          )}
          <button
            onClick={() => {
              setShowUpload((v) => !v);
              setUploadError(null);
              setUploadSuccess(null);
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition"
          >
            <Upload className="w-4 h-4" />
            Upload KTC Statement
          </button>
        </div>
      </div>

      {/* Upload Success Banner */}
      {uploadSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{uploadSuccess}</span>
          </div>
          <button onClick={() => setUploadSuccess(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Upload Drawer */}
      {showUpload && (
        <form
          onSubmit={handleUploadSubmit}
          className="bg-white rounded-2xl border-2 border-indigo-200 shadow-md p-6 space-y-4"
        >
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Upload Monthly KTC Credit Card Statement
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Supports KTC e-Statement <strong>.PDF</strong> (including password-protected),{' '}
                <strong>.XLSX / .XLS</strong> (raw or reconciled), and <strong>.CSV</strong>. Auto-classifies GCP vs Non-GCP AI/SaaS charges.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowUpload(false)}
              className="p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {uploadError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{uploadError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Statement Month (YYYYMM)
              </label>
              <select
                value={uploadMonth}
                onChange={(e) => setUploadMonth(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              >
                {monthOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label} ({o.value})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Statement File (.pdf, .xlsx, .csv)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.xlsx,.xls,.csv"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 border border-slate-300 rounded-lg p-1"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Lock className="w-3 h-3 text-slate-400" />
                PDF Password (Optional)
              </label>
              <input
                type="password"
                value={pdfPassword}
                onChange={(e) => setPdfPassword(e.target.value)}
                placeholder="e.g. DDMMYYYY (never stored)"
                autoComplete="off"
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <input
              type="text"
              value={uploadNotes}
              onChange={(e) => setUploadNotes(e.target.value)}
              placeholder="Optional note (e.g. Closing 19 Jan 2027)..."
              className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            <button
              type="submit"
              disabled={uploading || !uploadFile}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition"
            >
              <Upload className="w-4 h-4" />
              {uploading ? 'Parsing & Saving...' : 'Upload & Parse'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-rose-600 hover:text-rose-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
      ) : !statement ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
          <CreditCard className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-base font-semibold text-slate-700">
            No KTC Statement for {formatMonthLabel(selectedMonth)} ({selectedMonth})
          </div>
          <p className="text-xs text-slate-500">
            Click "Upload KTC Statement" above to upload a PDF, Excel, or CSV statement for this month.
          </p>
        </div>
      ) : (
        <>
          <div ref={summarySectionRef} className="space-y-6 rounded-2xl">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 whitespace-nowrap">
                    {statement.filename?.endsWith('.pdf') ? (
                      <FileText className="w-3.5 h-3.5 text-rose-500" />
                    ) : (
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    )}
                    {statement.source === 'uploaded' ? 'Uploaded Statement' : 'Built-in Snapshot'}
                  </div>
                  {statement.source === 'uploaded' && (
                    <button
                      data-export-hide="true"
                      onClick={() => handleDeleteMonth(statement.month)}
                      title="Delete uploaded statement"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <h2 className="text-lg font-bold text-slate-900">
                  {formatMonthLabel(statement.month)} Statement ({statement.month})
                </h2>
                <p className="text-xs text-slate-500 mt-1 truncate" title={statement.filename}>
                  File: {statement.filename}
                </p>
                {statement.uploadedBy && (
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    By {statement.uploadedBy} •{' '}
                    {new Date(statement.uploadedAt).toLocaleString('th-TH')}
                  </p>
                )}
              </div>

              <div className="mt-5 space-y-2.5">
                <div className="flex items-center justify-between p-3 rounded-xl bg-indigo-50/70 border border-indigo-100">
                  <span className="text-sm font-medium text-indigo-900">
                    Google Cloud ({gcpItems.length})
                  </span>
                  <span className="font-mono font-bold text-indigo-900">{formatThb(gcpTotal)}</span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50/70 border border-amber-100">
                  <span className="text-sm font-medium text-amber-900">
                    Non-GCP AI & SaaS ({nonGcpItems.length})
                  </span>
                  <span className="font-mono font-bold text-amber-900">{formatThb(nonGcpTotal)}</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                  <span className="text-sm font-semibold text-slate-700">Grand Total</span>
                  <span className="text-lg font-mono font-bold text-slate-900">
                    {formatThb(grandTotal)}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {chartMode === 'custom' && customGroups.length > 0
                      ? 'Expense Split by Custom Group'
                      : 'GCP vs Non-GCP Split'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {chartMode === 'custom' && customGroups.length > 0
                      ? `${customGroups.length} custom groups active across all KTC statements`
                      : `GCP accounts for ${grandTotal ? ((gcpTotal / grandTotal) * 100).toFixed(1) : 0}% of total card charges (${statement.items_count || rows.length} items)`}
                  </p>
                </div>
                {customGroups.length > 0 && (
                  <div
                    data-export-hide="true"
                    className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-medium self-start"
                  >
                    <button
                      onClick={() => setChartMode('custom')}
                      className={`px-2.5 py-1 rounded-md transition ${
                        chartMode === 'custom'
                          ? 'bg-white text-indigo-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      By Custom Group
                    </button>
                    <button
                      onClick={() => setChartMode('category')}
                      className={`px-2.5 py-1 rounded-md transition ${
                        chartMode === 'category'
                          ? 'bg-white text-indigo-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      GCP vs Non-GCP
                    </button>
                  </div>
                )}
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={88}
                      paddingAngle={3}
                    >
                      {pieData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v) => formatThb(v)} />
                    <Legend verticalAlign="bottom" height={32} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Custom Expense Groups Summary Strip */}
          {customGroups.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Tags className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Expense Breakdown by Custom Group
                  </h3>
                  <span data-export-hide="true" className="text-xs text-slate-400">
                    (Click a group to filter table)
                  </span>
                </div>
                {customGroupFilter !== 'ALL' && (
                  <button
                    data-export-hide="true"
                    onClick={() => setCustomGroupFilter('ALL')}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                  >
                    Show all groups
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5 gap-3">
                {customGroupBreakdown.map((g) => {
                  const isActive = customGroupFilter === g.id;
                  const share = grandTotal > 0 ? (g.total_thb / grandTotal) * 100 : 0;
                  return (
                    <div
                      key={g.id}
                      onClick={() => setCustomGroupFilter(isActive ? 'ALL' : g.id)}
                      className={`rounded-xl border p-3.5 cursor-pointer transition flex flex-col justify-between ${
                        isActive
                          ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 hover:border-slate-300 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: g.color }}
                          />
                          <span className="text-xs font-semibold text-slate-800 leading-snug">
                            {g.name}
                          </span>
                        </div>
                        {g.id !== 'UNGROUPED' && (
                          <button
                            data-export-hide="true"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteCustomGroup(g.id, g.name);
                            }}
                            title="Delete group"
                            className="text-slate-400 hover:text-rose-600 p-0.5 rounded"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="mt-2 flex items-baseline justify-between">
                        <span className="text-base font-mono font-bold text-slate-900">
                          {formatThb(g.total_thb)}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {share.toFixed(1)}% • {g.count}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          </div>

          {/* Line Items Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Statement Line Items ({rows.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tick checkboxes to select projects/services and create or assign a custom expense group
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search item, group, or note..."
                    className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 w-56"
                  />
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-medium">
                  {['ALL', 'GCP', 'Non-GCP'].map((g) => (
                    <button
                      key={g}
                      onClick={() => setGroupFilter(g)}
                      className={`px-3 py-1 rounded-md transition ${
                        groupFilter === g
                          ? 'bg-white text-indigo-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => exportKtcCsv(rows, statement.month)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition"
                >
                  <Download className="w-4 h-4" />
                  CSV
                </button>
                <button
                  onClick={handleExportKtcExcel}
                  disabled={exportingExcel}
                  className="inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white transition"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {exportingExcel ? 'Exporting...' : 'Excel'}
                </button>
              </div>
            </div>

            {/* Bulk Group Action Bar (appears when items are selected) */}
            {selectedNames.size > 0 && (
              <div className="bg-indigo-50 border-b border-indigo-200 px-5 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-indigo-900">
                  <FolderPlus className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>{selectedNames.size} project / service selected</span>
                  <button
                    onClick={() => setSelectedNames(new Set())}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800 underline ml-1"
                  >
                    Clear
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Create New Group */}
                  <form onSubmit={handleCreateGroupAndAssign} className="flex items-center gap-1.5">
                    <div className="flex items-center gap-1 bg-white border border-indigo-200 rounded-lg px-2 py-1">
                      {GROUP_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setNewGroupColor(c)}
                          className={`w-4 h-4 rounded-full transition ${
                            newGroupColor === c ? 'ring-2 ring-offset-1 ring-slate-700 scale-110' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <input
                      type="text"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="New group name (e.g. AI Tools, PhoneNow)..."
                      className="text-xs bg-white border border-indigo-300 rounded-lg px-2.5 py-1.5 w-60 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                    <button
                      type="submit"
                      disabled={savingGroups || !newGroupName.trim()}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                    >
                      {savingGroups ? 'Saving...' : 'Create Group'}
                    </button>
                  </form>

                  {/* Assign to existing group */}
                  {customGroups.length > 0 && (
                    <select
                      defaultValue=""
                      disabled={savingGroups}
                      onChange={(e) => {
                        if (e.target.value) {
                          handleAssignToExistingGroup(e.target.value);
                          e.target.value = '';
                        }
                      }}
                      className="text-xs bg-white border border-indigo-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none"
                    >
                      <option value="">Move to existing group...</option>
                      {customGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {customGroups.length > 0 && (
                    <button
                      onClick={handleUnassignSelected}
                      disabled={savingGroups}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition"
                    >
                      Remove Group
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/80 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200/80">
                    <th className="py-3 pl-4 pr-2 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-4 text-left font-semibold">Project / Service</th>
                    <th className="py-3 px-4 text-left font-semibold">Custom Group</th>
                    <th className="py-3 px-4 text-left font-semibold">Account / Category</th>
                    <th className="py-3 px-4 text-right font-semibold">Billed (Orig)</th>
                    <th className="py-3 px-4 text-right font-semibold">KTC Billed (THB)</th>
                    <th className="py-3 px-4 text-left font-semibold">Notes / Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, i) => {
                    const pName = String(r.project_name || '').trim();
                    const isChecked = selectedNames.has(pName);
                    return (
                      <tr
                        key={i}
                        className={`transition ${
                          isChecked ? 'bg-indigo-50/50' : 'hover:bg-slate-50/60'
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectName(pName)}
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{r.project_name}</div>
                          <div className="text-xs text-slate-400 font-mono">
                            {r.trans_date ? `${r.trans_date}` : ''}
                            {r.project_id && r.project_id !== '-' ? ` ${r.project_id}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {r.customGroupName ? (
                            <span
                              className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full text-white shadow-sm"
                              style={{ backgroundColor: r.customGroupColor }}
                            >
                              <Tag className="w-3 h-3" />
                              {r.customGroupName}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Ungrouped</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex text-xs font-medium px-2 py-0.5 rounded-full border ${
                              r.category === 'GCP'
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {r.billing_account_name}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-700">
                          {formatOrig(r.billed_orig, r.currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">
                          {formatThb(r.ktc_thb)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500 max-w-md">{r.notes}</td>
                      </tr>
                    );
                  })}
                </tbody>
                {rows.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-50 font-semibold border-t border-slate-200">
                      <td colSpan={5} className="py-3 px-4 text-slate-700">
                        Filtered Total ({rows.length} items)
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900">
                        {formatThb(filteredSumThb)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
