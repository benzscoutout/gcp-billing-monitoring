import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const NON_GCP_PATTERNS = [
  { re: /OPENROUTER/i, label: 'OpenRouter API' },
  { re: /CHATGPT/i, label: 'OpenAI ChatGPT Sub' },
  { re: /OPENAI/i, label: 'OpenAI API' },
  { re: /ANTHROPIC|CLAUDE/i, label: 'Anthropic API' },
  { re: /CURSOR/i, label: 'Cursor (IDE & Usage)' },
  { re: /GOOGLE\s*ONE/i, label: 'Google One' },
  { re: /FIGMA/i, label: 'Figma' },
  { re: /ATLASSIAN|JIRA|CONFLUENCE/i, label: 'Atlassian' },
  { re: /SENTRY/i, label: 'Sentry' },
  { re: /IMGIX/i, label: 'Imgix' },
  { re: /GITHUB/i, label: 'GitHub' },
  { re: /VERCEL/i, label: 'Vercel' },
  { re: /CLOUDFLARE/i, label: 'Cloudflare' },
  { re: /SUPABASE/i, label: 'Supabase' },
  { re: /NOTION/i, label: 'Notion' },
  { re: /SLACK/i, label: 'Slack' },
  { re: /LINEAR/i, label: 'Linear' },
  { re: /NETLIFY/i, label: 'Netlify' },
  { re: /DIGITALOCEAN/i, label: 'DigitalOcean' },
  { re: /NAME-?CHEAP/i, label: 'Namecheap' },
  { re: /AWS|AMAZON WEB SERVICES/i, label: 'AWS' },
];

const GCP_PATTERN = /GOOGLE\s*\*?\s*CLOUD|CLOUD\.GOOGLE|GCP\b|GOOGLE\s+CLOUD\s+PLATFORM/i;

const SKIP_LINE_PATTERN =
  /^PAYMENT[-\s]|PAYMENT[-\s](?:SCB|KBANK|KTB|BBL|BAY|TTB|UOB|GSB|CIMB|LH|KKP|TISCO|KTC|RECEIVED|THANK|BY|ONLINE|INTERNET|MOBILE|AUTO)|DIRECT\s+DEBIT|THANK\s+YOU|PREVIOUS\s+BALANCE|NEW\s+BALANCE|MINIMUM\s+PAYMENT|TOTAL\s+BALANCE|SUBTOTAL|CREDIT\s+LIMIT|AVAILABLE\s+CREDIT|ยอดยกมา|ยอดเรียกเก็บรอบที่แล้ว|สรุปยอดรอบนี้|ยอดชำระ|ชำระเงิน|รวมทั้งสิ้น/i;

function parseNumber(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val)
    .replace(/[฿$,\s]/g, '')
    .replace(/CR$/i, '');
  const isCredit = /CR$/i.test(String(val).trim());
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return 0;
  return isCredit ? -Math.abs(num) : num;
}

function classifyMerchant(description) {
  const desc = String(description || '').trim();
  if (GCP_PATTERN.test(desc)) {
    const codeMatch = desc.match(/GOOGLE\s*\*?\s*CLOUD\s+([A-Z0-9]{5,8})/i);
    return {
      category: 'GCP',
      group: 'Google Cloud (GCP)',
      project_name: codeMatch ? `Google Cloud (${codeMatch[1]})` : desc,
      statement_code: codeMatch ? codeMatch[1] : null,
    };
  }
  for (const p of NON_GCP_PATTERNS) {
    if (p.re.test(desc)) {
      return {
        category: 'Non-GCP',
        group: 'Non-GCP',
        project_name: p.label,
        statement_code: null,
      };
    }
  }
  return {
    category: 'Non-GCP',
    group: 'Non-GCP',
    project_name: desc.slice(0, 60) || 'Other Charge',
    statement_code: null,
  };
}

function buildStatementResult(month, filename, items, formatDetected) {
  const gcpItems = items.filter((x) => x.category === 'GCP');
  const nonGcpItems = items.filter((x) => x.category !== 'GCP');
  const gcpTotal = Math.round(gcpItems.reduce((s, x) => s + (Number(x.ktc_thb) || 0), 0) * 100) / 100;
  const nonGcpTotal =
    Math.round(nonGcpItems.reduce((s, x) => s + (Number(x.ktc_thb) || 0), 0) * 100) / 100;
  const grandTotal = Math.round((gcpTotal + nonGcpTotal) * 100) / 100;

  return {
    month,
    filename,
    format_detected: formatDetected,
    gcp_total_thb: gcpTotal,
    non_gcp_total_thb: nonGcpTotal,
    grand_total_thb: grandTotal,
    gcp_count: gcpItems.length,
    non_gcp_count: nonGcpItems.length,
    items_count: items.length,
    ktc_gcp: gcpItems,
    ktc_non_gcp: nonGcpItems,
  };
}

function parseReconciledWorkbook(wb, month, filename) {
  const ws = wb.Sheets['Summary by Project'];
  if (!ws) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
  const items = [];
  let section = null;

  for (let i = 3; i < rows.length; i++) {
    const row = rows[i] || [];
    const first = String(row[0] || '').trim();
    if (first.startsWith('PART 1:')) {
      section = 'GCP';
      continue;
    }
    if (first.startsWith('PART 2:')) {
      section = 'Non-GCP';
      continue;
    }
    if (
      !first ||
      first.startsWith('SUBTOTAL') ||
      first.startsWith('GRAND TOTAL') ||
      first.startsWith('Billing Account')
    ) {
      continue;
    }
    if (!section) continue;

    const orig = parseNumber(row[5]);
    const fx = parseNumber(row[6]) || 1;
    const ktcThbCol = row[7] !== null && row[7] !== '' ? parseNumber(row[7]) : null;
    const thb = ktcThbCol && ktcThbCol !== 0 ? ktcThbCol : Math.round(orig * fx * 100) / 100;

    items.push({
      category: section,
      billing_account_name: first,
      billing_account_id: String(row[1] || '-').trim(),
      project_name: String(row[2] || '').trim(),
      project_id: String(row[3] || '-').trim(),
      currency: String(row[4] || 'THB').trim(),
      billed_orig: Math.round(orig * 100) / 100,
      fx_rate: Math.round(fx * 10000) / 10000,
      ktc_thb: Math.round(thb * 100) / 100,
      trans_date: null,
      notes: String(row[10] || '').trim(),
    });
  }

  if (items.length === 0) return null;
  return buildStatementResult(month, filename, items, 'reconciled_excel');
}

function parseGenericTableRows(rows, month, filename, formatDetected) {
  if (!rows || rows.length < 2) {
    throw new Error('No tabular transaction rows found in file.');
  }

  // Locate header row
  let headerIdx = 0;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const joined = (rows[i] || []).map((c) => String(c || '').toLowerCase()).join(' ');
    if (
      (joined.includes('description') ||
        joined.includes('merchant') ||
        joined.includes('detail') ||
        joined.includes('รายการ')) &&
      (joined.includes('amount') || joined.includes('thb') || joined.includes('จำนวน'))
    ) {
      headerIdx = i;
      break;
    }
  }

  const headers = (rows[headerIdx] || []).map((h) => String(h || '').trim().toLowerCase());
  const findCol = (patterns) => {
    for (const p of patterns) {
      const idx = headers.findIndex((h) => h.includes(p));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const dateCol = findCol(['trans date', 'transaction date', 'date', 'วันที่']);
  const descCol = findCol(['description', 'merchant', 'project', 'service', 'detail', 'รายการ']);
  const thbCol = findCol(['ktc amount', 'amount (thb)', 'thb', 'baht', 'amount', 'จำนวนเงิน']);
  const origCol = findCol(['orig amount', 'billed amt', 'foreign amount']);
  const currCol = findCol(['currency', 'curr', 'สกุล']);
  const notesCol = findCol(['notes', 'remark', 'หมายเหตุ']);

  if (descCol === -1 || thbCol === -1) {
    throw new Error(
      'Could not detect Description and Amount columns. Supported columns: Date, Description/Merchant, Amount (THB).'
    );
  }

  const items = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const desc = String(row[descCol] || '').trim();
    if (!desc || SKIP_LINE_PATTERN.test(desc)) continue;

    const thb = parseNumber(row[thbCol]);
    if (thb === 0) continue;

    const orig = origCol !== -1 ? parseNumber(row[origCol]) : thb;
    const curr = currCol !== -1 && row[currCol] ? String(row[currCol]).trim().toUpperCase() : 'THB';
    const transDate = dateCol !== -1 && row[dateCol] ? String(row[dateCol]).trim() : null;
    const extraNotes = notesCol !== -1 && row[notesCol] ? String(row[notesCol]).trim() : '';

    const cls = classifyMerchant(desc);
    items.push({
      category: cls.category,
      billing_account_name: cls.group,
      billing_account_id: '-',
      project_name: cls.project_name,
      project_id: '-',
      currency: curr,
      billed_orig: Math.round((orig || thb) * 100) / 100,
      fx_rate: curr === 'THB' || !orig ? 1 : Math.round((thb / orig) * 10000) / 10000,
      ktc_thb: Math.round(thb * 100) / 100,
      trans_date: transDate,
      notes: extraNotes || desc,
    });
  }

  if (items.length === 0) {
    throw new Error('Parsed file successfully, but found 0 billable transaction rows.');
  }
  return buildStatementResult(month, filename, items, formatDetected);
}

async function parsePdfStatement(buffer, month, filename, password) {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    password: password || undefined,
    useSystemFonts: true,
    isEvalSupported: false,
  });

  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new Error(
        password
          ? 'Incorrect PDF password. Please check and try again.'
          : 'This PDF is password-protected. Please enter the PDF password and upload again.'
      );
    }
    throw new Error(`Unable to read PDF file: ${err?.message || 'invalid PDF'}`);
  }

  const lines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    // Group text items by Y coordinate (rounded to 2px)
    const rowMap = new Map();
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 2) * 2;
      if (!rowMap.has(y)) rowMap.set(y, []);
      rowMap.get(y).push({ x: item.transform[4], text: item.str.trim() });
    }
    const sortedYs = Array.from(rowMap.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const parts = rowMap.get(y).sort((a, b) => a.x - b.x);
      lines.push(parts.map((pt) => pt.text).join(' '));
    }
  }

  // Standard KTC transaction line: DD/MM/YY [DD/MM/YY] <DESCRIPTION> [- ]<AMOUNT>[ CR]
  const txRegex =
    /^(\d{2}\/\d{2}\/\d{2,4})\s+(?:(\d{2}\/\d{2}\/\d{2,4})\s+)?(.+?)\s+((?:-\s*)?[\d,]+\.\d{2}(?:\s*CR)?)$/i;
  const fxLineRegex = /\b(USD|US\s*DOLLAR|EUR|SGD|GBP|JPY)\s+([\d,]+\.\d{2})\b/i;

  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || SKIP_LINE_PATTERN.test(line)) continue;

    const match = line.match(txRegex);
    if (!match) continue;

    const transDate = match[1];
    const desc = match[3].trim();
    const rawAmt = match[4].trim();

    if (SKIP_LINE_PATTERN.test(desc)) continue;
    const thb = parseNumber(rawAmt);
    if (thb === 0) continue;

    // Look ahead 1 line for foreign currency detail (e.g. "USD 25.00")
    let curr = 'THB';
    let orig = thb;
    const nextLine = lines[i + 1] || '';
    const fxMatch = nextLine.match(fxLineRegex) || desc.match(fxLineRegex);
    if (fxMatch) {
      curr = fxMatch[1].toUpperCase().startsWith('US') ? 'USD' : fxMatch[1].toUpperCase();
      const parsedOrig = parseNumber(fxMatch[2]);
      if (parsedOrig) {
        orig = thb < 0 ? -Math.abs(parsedOrig) : Math.abs(parsedOrig);
      }
    }

    const cls = classifyMerchant(desc);
    items.push({
      category: cls.category,
      billing_account_name: cls.group,
      billing_account_id: '-',
      project_name: cls.project_name,
      project_id: '-',
      currency: curr,
      billed_orig: Math.round(orig * 100) / 100,
      fx_rate: curr === 'THB' || !orig ? 1 : Math.round((thb / orig) * 10000) / 10000,
      ktc_thb: Math.round(thb * 100) / 100,
      trans_date: transDate,
      notes: desc,
    });
  }

  if (items.length === 0) {
    throw new Error(
      'Could not extract transaction lines from this PDF. Try exporting as Excel/CSV or check if the PDF is a scanned image.'
    );
  }

  return buildStatementResult(month, filename, items, 'ktc_pdf');
}

export async function parseKtcFile({ buffer, filename, month, password }) {
  const lower = String(filename || '').toLowerCase();

  if (lower.endsWith('.pdf')) {
    return parsePdfStatement(buffer, month, filename, password);
  }

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const reconciled = parseReconciledWorkbook(wb, month, filename);
    if (reconciled) return reconciled;
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: null });
    return parseGenericTableRows(rows, month, filename, 'excel');
  }

  if (lower.endsWith('.csv')) {
    const wb = XLSX.read(buffer.toString('utf8'), { type: 'string' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: null });
    return parseGenericTableRows(rows, month, filename, 'csv');
  }

  throw new Error('Unsupported file type. Please upload a .pdf, .xlsx, .xls, or .csv file.');
}
