import ExcelJS from 'exceljs';

const HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1F4E78' },
};

const HEADER_FONT = {
  bold: true,
  color: { argb: 'FFFFFFFF' },
  size: 11,
};

const TOTAL_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFEEF2FF' },
};

const TOTAL_FONT = {
  bold: true,
  color: { argb: 'FF1E1B4B' },
  size: 11,
};

function styleHeaderRow(ws, colCount) {
  const row = ws.getRow(1);
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

function autoFitColumns(ws, minWidth = 12, maxWidth = 44) {
  ws.columns.forEach((col) => {
    let maxLen = minWidth;
    col.eachCell({ includeEmpty: false }, (cell) => {
      const text = cell.value == null ? '' : String(cell.value);
      if (text.length + 3 > maxLen) maxLen = text.length + 3;
    });
    col.width = Math.min(maxWidth, maxLen);
  });
}

export async function buildBillingWorkbook(payload, mode = 'hybrid') {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GCP Billing Monitor (scoutout.net)';
  wb.created = new Date();

  const fx = payload.fx || 34.72;
  const projectList =
    mode === 'hybrid'
      ? [...(payload.projects || []), ...(payload.snapshotPendingProjects || [])]
      : [...(payload.projects || [])];
  projectList.sort((a, b) => b.est_thb - a.est_thb);

  const totalProjectThb = projectList.reduce((s, p) => s + (Number(p.est_thb) || 0), 0);

  // Sheet 1: Summary by Project
  const wsProj = wb.addWorksheet(`Projects ${payload.month}`);
  wsProj.addRow([
    'Billing Account',
    'Billing Account ID',
    'Project Name',
    'Project ID',
    'Source',
    'Currency',
    'Gross Cost',
    'Credits',
    'Net Cost',
    `Est. THB (FX ${fx})`,
    '% Share',
  ]);
  styleHeaderRow(wsProj, 11);

  for (const p of projectList) {
    const share = totalProjectThb > 0 ? (Number(p.est_thb) || 0) / totalProjectThb : 0;
    const r = wsProj.addRow([
      p.billing_account_name,
      p.billing_account_id,
      p.project_name,
      p.project_id,
      p.source === 'bigquery' ? 'Live BigQuery' : 'Dec 20 Snapshot',
      p.currency,
      Number(p.gross_cost) || 0,
      Number(p.credits) || 0,
      Number(p.net_cost) || 0,
      Number(p.est_thb) || 0,
      share,
    ]);
    [7, 8, 9, 10].forEach((c) => (r.getCell(c).numFmt = '#,##0.00'));
    r.getCell(11).numFmt = '0.0%';
  }

  const totalRow = wsProj.addRow([
    'TOTAL',
    '',
    `${projectList.length} Projects`,
    '',
    '',
    'THB',
    '',
    '',
    '',
    Math.round(totalProjectThb * 100) / 100,
    1,
  ]);
  for (let c = 1; c <= 11; c++) {
    totalRow.getCell(c).fill = TOTAL_FILL;
    totalRow.getCell(c).font = TOTAL_FONT;
  }
  totalRow.getCell(10).numFmt = '#,##0.00';
  totalRow.getCell(11).numFmt = '0.0%';
  autoFitColumns(wsProj);

  // Sheet 2: Billing Accounts (12)
  const wsAcc = wb.addWorksheet('Billing Accounts (12)');
  wsAcc.addRow([
    'Billing Account',
    'Billing Account ID',
    'BQ Status',
    'Currency',
    'Monthly Budget (Orig)',
    'Monthly Budget (THB)',
    'Spend (Orig)',
    'Spend (THB)',
    '% Budget Used',
    'Export Dataset',
  ]);
  styleHeaderRow(wsAcc, 10);

  let sumBudgetThb = 0;
  let sumSpendThb = 0;
  for (const a of payload.accounts || []) {
    const bThb = Number(a.monthlyBudgetThb) || 0;
    const sThb = Number(a.effectiveThb) || 0;
    sumBudgetThb += bThb;
    sumSpendThb += sThb;
    const r = wsAcc.addRow([
      a.name,
      a.id,
      a.bqStatus === 'ready' ? 'BQ Live' : a.bqStatus === 'pending' ? 'Waiting BQ' : 'Error',
      a.currency,
      Number(a.monthlyBudget) || 0,
      bThb,
      Number(a.effectiveOrig) || 0,
      sThb,
      (Number(a.budgetUsagePct) || 0) / 100,
      `${a.exportProject}.${a.dataset}`,
    ]);
    [5, 6, 7, 8].forEach((c) => (r.getCell(c).numFmt = '#,##0.00'));
    r.getCell(9).numFmt = '0.0%';
  }

  const accTotal = wsAcc.addRow([
    'TOTAL',
    '',
    `${payload.totals?.ready_count || 0}/${payload.totals?.total_accounts || 12} Live`,
    'THB',
    '',
    Math.round(sumBudgetThb * 100) / 100,
    '',
    Math.round(sumSpendThb * 100) / 100,
    sumBudgetThb > 0 ? sumSpendThb / sumBudgetThb : 0,
    '',
  ]);
  for (let c = 1; c <= 10; c++) {
    accTotal.getCell(c).fill = TOTAL_FILL;
    accTotal.getCell(c).font = TOTAL_FONT;
  }
  [6, 8].forEach((c) => (accTotal.getCell(c).numFmt = '#,##0.00'));
  accTotal.getCell(9).numFmt = '0.0%';
  autoFitColumns(wsAcc);

  // Sheet 3: Top GCP Services (Live BQ)
  const wsSvc = wb.addWorksheet('Top GCP Services');
  wsSvc.addRow(['Service Name', 'Projects Count', 'Net Cost (THB)', '% Share']);
  styleHeaderRow(wsSvc, 4);
  for (const s of payload.services || []) {
    const r = wsSvc.addRow([
      s.service,
      Number(s.projects_count) || 0,
      Number(s.total_thb) || 0,
      (Number(s.share_pct) || 0) / 100,
    ]);
    r.getCell(3).numFmt = '#,##0.00';
    r.getCell(4).numFmt = '0.0%';
  }
  autoFitColumns(wsSvc);

  // Sheet 4: Daily Spend Trend (Live BQ)
  const wsDaily = wb.addWorksheet('Daily Spend Trend');
  wsDaily.addRow(['Date (Asia/Bangkok)', 'Daily Net Spend (THB)']);
  styleHeaderRow(wsDaily, 2);
  for (const d of payload.dailyTrend || []) {
    const r = wsDaily.addRow([d.date, Number(d.total_thb) || 0]);
    r.getCell(2).numFmt = '#,##0.00';
  }
  autoFitColumns(wsDaily);

  return wb.xlsx.writeBuffer();
}

export async function buildKtcWorkbook(statement, customGroups = []) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GCP Billing Monitor (scoutout.net)';
  wb.created = new Date();

  const itemToGroup = new Map();
  for (const g of customGroups) {
    for (const itemName of g.items || []) {
      itemToGroup.set(itemName.toLowerCase(), g.name);
    }
  }
  const resolveGroup = (projectName) =>
    itemToGroup.get(String(projectName || '').trim().toLowerCase()) || 'Ungrouped';

  const gcpItems = statement.ktc_gcp || [];
  const nonGcpItems = statement.ktc_non_gcp || [];
  const gcpTotal = Number(statement.gcp_total_thb) || 0;
  const nonGcpTotal = Number(statement.non_gcp_total_thb) || 0;
  const grandTotal = Number(statement.grand_total_thb) || gcpTotal + nonGcpTotal;

  // Sheet 1: Summary
  const wsSum = wb.addWorksheet('KTC Summary');
  wsSum.addRow(['Category', 'Items Count', 'Total (THB)', '% Share']);
  styleHeaderRow(wsSum, 4);

  const r1 = wsSum.addRow([
    'Google Cloud (GCP)',
    gcpItems.length,
    gcpTotal,
    grandTotal > 0 ? gcpTotal / grandTotal : 0,
  ]);
  const r2 = wsSum.addRow([
    'Non-GCP AI & SaaS',
    nonGcpItems.length,
    nonGcpTotal,
    grandTotal > 0 ? nonGcpTotal / grandTotal : 0,
  ]);
  [r1, r2].forEach((r) => {
    r.getCell(3).numFmt = '#,##0.00';
    r.getCell(4).numFmt = '0.0%';
  });

  const rt = wsSum.addRow(['GRAND TOTAL', gcpItems.length + nonGcpItems.length, grandTotal, 1]);
  for (let c = 1; c <= 4; c++) {
    rt.getCell(c).fill = TOTAL_FILL;
    rt.getCell(c).font = TOTAL_FONT;
  }
  rt.getCell(3).numFmt = '#,##0.00';
  rt.getCell(4).numFmt = '0.0%';
  autoFitColumns(wsSum);

  // Sheet 2: By Custom Group (if any groups exist)
  const combined = [
    ...gcpItems.map((x) => ({ ...x, category: 'GCP', custom_group: resolveGroup(x.project_name) })),
    ...nonGcpItems.map((x) => ({
      ...x,
      category: 'Non-GCP',
      custom_group: resolveGroup(x.project_name),
    })),
  ].sort((a, b) => (Number(b.ktc_thb) || 0) - (Number(a.ktc_thb) || 0));

  if (customGroups.length > 0) {
    const wsGrp = wb.addWorksheet('By Custom Group');
    wsGrp.addRow(['Custom Group', 'Items Count', 'Total (THB)', '% Share']);
    styleHeaderRow(wsGrp, 4);

    const grpMap = new Map();
    for (const item of combined) {
      const key = item.custom_group;
      if (!grpMap.has(key)) grpMap.set(key, { name: key, count: 0, total: 0 });
      const entry = grpMap.get(key);
      entry.count += 1;
      entry.total += Number(item.ktc_thb) || 0;
    }
    const grpRows = Array.from(grpMap.values()).sort((a, b) => b.total - a.total);
    for (const g of grpRows) {
      const r = wsGrp.addRow([
        g.name,
        g.count,
        Math.round(g.total * 100) / 100,
        grandTotal > 0 ? g.total / grandTotal : 0,
      ]);
      r.getCell(3).numFmt = '#,##0.00';
      r.getCell(4).numFmt = '0.0%';
    }
    const gt = wsGrp.addRow(['GRAND TOTAL', combined.length, grandTotal, 1]);
    for (let c = 1; c <= 4; c++) {
      gt.getCell(c).fill = TOTAL_FILL;
      gt.getCell(c).font = TOTAL_FONT;
    }
    gt.getCell(3).numFmt = '#,##0.00';
    gt.getCell(4).numFmt = '0.0%';
    autoFitColumns(wsGrp);
  }

  // Sheet 3: All Line Items
  const wsAll = wb.addWorksheet(`KTC Items ${statement.month}`);
  wsAll.addRow([
    'Category',
    'Custom Group',
    'Trans Date',
    'Group / Account',
    'Project / Service',
    'Currency',
    'Billed (Orig)',
    'KTC Amount (THB)',
    'Notes / Description',
  ]);
  styleHeaderRow(wsAll, 9);

  for (const item of combined) {
    const r = wsAll.addRow([
      item.category,
      item.custom_group,
      item.trans_date || '',
      item.billing_account_name || '',
      item.project_name || '',
      item.currency || 'THB',
      Number(item.billed_orig) || 0,
      Number(item.ktc_thb) || 0,
      item.notes || '',
    ]);
    r.getCell(7).numFmt = '#,##0.00';
    r.getCell(8).numFmt = '#,##0.00';
  }

  const allTotal = wsAll.addRow(['TOTAL', '', '', '', `${combined.length} items`, 'THB', '', grandTotal, '']);
  for (let c = 1; c <= 9; c++) {
    allTotal.getCell(c).fill = TOTAL_FILL;
    allTotal.getCell(c).font = TOTAL_FONT;
  }
  allTotal.getCell(8).numFmt = '#,##0.00';
  autoFitColumns(wsAll);

  return wb.xlsx.writeBuffer();
}
