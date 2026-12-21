export function formatThb(value) {
  const num = Number(value) || 0;
  return `฿${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatOrig(value, currency) {
  const num = Number(value) || 0;
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'USD' ? `$${formatted}` : `฿${formatted}`;
}

export function formatMonthLabel(yyyymm) {
  if (!yyyymm || yyyymm.length !== 6) return yyyymm;
  const y = Number(yyyymm.slice(0, 4));
  const m = Number(yyyymm.slice(4, 6)) - 1;
  const d = new Date(y, m, 1);
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function getMonthOptions() {
  const now = new Date();
  const options = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    options.push({ value: val, label: formatMonthLabel(val) });
  }
  return options;
}

export function exportProjectsCsv(projects, month, fx) {
  const headers = [
    'Billing Account',
    'Billing Account ID',
    'Project Name',
    'Project ID',
    'Currency',
    'Gross Cost',
    'Credits',
    'Net Cost',
    `Est THB (FX ${fx})`,
    'Source',
  ];
  const rows = projects.map((p) => [
    p.billing_account_name,
    p.billing_account_id,
    p.project_name,
    p.project_id,
    p.currency,
    p.gross_cost,
    p.credits,
    p.net_cost,
    p.est_thb,
    p.source,
  ]);
  const csv = [headers, ...rows]
    .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gcp-billing-${month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
