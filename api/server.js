import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { BigQuery } from '@google-cloud/bigquery';
import { Storage } from '@google-cloud/storage';
import admin from 'firebase-admin';
import multer from 'multer';
import { parseKtcFile } from './ktc-parser.js';
import { buildBillingWorkbook, buildKtcWorkbook } from './excel-exporter.js';
import {
  BILLING_ACCOUNTS,
  BILLING_ACCOUNT_MAP,
  DEFAULT_FX_USD_TO_THB,
  QUOTA_PROJECT,
} from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapshotData = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'snapshot-dec2026.json'), 'utf8')
);

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'scoutout-mang-prod';
const ALLOWED_DOMAINS = (process.env.ALLOWED_DOMAINS || 'scoutout.net')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const ALLOWED_EMAILS = (process.env.ALLOWED_EMAILS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const ALLOWED_ORIGINS = new Set([
  'https://scoutout-billing-monitor.web.app',
  'https://scoutout-billing-monitor.firebaseapp.com',
  'http://localhost:5173',
]);

if (!admin.apps.length) {
  admin.initializeApp({ projectId: FIREBASE_PROJECT_ID });
}

const app = express();
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin requests (no Origin header) and explicitly allowed origins
      if (!origin || ALLOWED_ORIGINS.has(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  })
);

app.use(express.json({ limit: '16kb' }));

const bigquery = new BigQuery({ projectId: QUOTA_PROJECT });
const storage = new Storage();
const KTC_BUCKET_NAME = process.env.KTC_BUCKET_NAME || 'scoutout-billing-monitor-ktc';
const ktcBucket = storage.bucket(KTC_BUCKET_NAME);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max
  fileFilter(_req, file, cb) {
    const lower = (file.originalname || '').toLowerCase();
    if (
      lower.endsWith('.pdf') ||
      lower.endsWith('.xlsx') ||
      lower.endsWith('.xls') ||
      lower.endsWith('.csv')
    ) {
      return cb(null, true);
    }
    return cb(new Error('Only .pdf, .xlsx, .xls, and .csv files are supported'));
  },
});

function getDefaultDec2026Statement() {
  const gcpItems = (snapshotData.ktc_gcp || []).map((x) => ({ ...x, category: 'GCP' }));
  const nonGcpItems = (snapshotData.ktc_non_gcp || []).map((x) => ({ ...x, category: 'Non-GCP' }));
  const gcpTotal = Math.round(gcpItems.reduce((s, x) => s + (Number(x.ktc_thb) || 0), 0) * 100) / 100;
  const nonGcpTotal =
    Math.round(nonGcpItems.reduce((s, x) => s + (Number(x.ktc_thb) || 0), 0) * 100) / 100;
  return {
    month: '202612',
    filename: 'GCP_Billing_Breakdown_Dec2026.xlsx',
    format_detected: 'built_in_reconciled',
    source: 'built_in',
    uploadedAt: '2026-12-21T00:00:00.000Z',
    uploadedBy: 'benz@scoutout.net',
    gcp_total_thb: gcpTotal,
    non_gcp_total_thb: nonGcpTotal,
    grand_total_thb: Math.round((gcpTotal + nonGcpTotal) * 100) / 100,
    gcp_count: gcpItems.length,
    non_gcp_count: nonGcpItems.length,
    items_count: gcpItems.length + nonGcpItems.length,
    ktc_gcp: gcpItems,
    ktc_non_gcp: nonGcpItems,
  };
}

// Simple in-memory TTL cache (2 minutes)
const CACHE_TTL_MS = 2 * 60 * 1000;
const responseCache = new Map();

function isAuthorizedEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (ALLOWED_EMAILS.length > 0 && ALLOWED_EMAILS.includes(normalized)) {
    return true;
  }
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx < 1) return false;
  const domain = normalized.slice(atIdx + 1);
  return ALLOWED_DOMAINS.includes(domain);
}

async function requireGoogleAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const decoded = await admin.auth().verifyIdToken(token);

    // Strictly enforce Google Sign-In only (blocks anonymous and email/password accounts)
    const provider = decoded.firebase?.sign_in_provider;
    if (provider !== 'google.com') {
      return res.status(403).json({
        error: 'Google Sign-In is required',
      });
    }

    if (!decoded.email_verified || !isAuthorizedEmail(decoded.email)) {
      return res.status(403).json({
        error: `Access denied for ${decoded.email || 'this account'}. Authorized domain: @${ALLOWED_DOMAINS.join(', @')}`,
      });
    }

    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name || decoded.email,
      picture: decoded.picture || null,
    };
    return next();
  } catch (err) {
    console.warn('Auth verification failed:', err?.code || err?.message);
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

function getCurrentInvoiceMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}${m}`;
}

function getPrevInvoiceMonth(yyyymm) {
  const y = Number(yyyymm.slice(0, 4));
  const m = Number(yyyymm.slice(4, 6));
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getCutoffInfo(rawMonth) {
  const y = Number(rawMonth.slice(0, 4));
  const m = Number(rawMonth.slice(4, 6));
  const prevMonth = getPrevInvoiceMonth(rawMonth);
  const py = Number(prevMonth.slice(0, 4));
  const pm = Number(prevMonth.slice(4, 6));
  const prevLastDay = new Date(py, pm, 0).getDate();

  const now = new Date();
  const curY = now.getFullYear();
  const curM = now.getMonth() + 1;

  // For the current in-progress month, compare up to today's day-of-month (same period).
  // For past completed months, compare full month vs full previous month.
  const isCurrentMonth = y === curY && m === curM;
  const cutoffDay = isCurrentMonth ? now.getDate() : new Date(y, m, 0).getDate();
  const clampedPrevDay = Math.min(cutoffDay, prevLastDay);
  const prevCutoffDate = `${py}-${String(pm).padStart(2, '0')}-${String(clampedPrevDay).padStart(2, '0')}`;

  return {
    prevMonth,
    cutoffDay,
    prevCutoffDate,
    isCurrentMonth,
    periodLabel: isCurrentMonth ? `Day 1–${cutoffDay}` : 'Full Month',
  };
}

function toThb(amount, currency, fx) {
  const n = Number(amount) || 0;
  return currency === 'USD' ? n * fx : n;
}

async function discoverTables() {
  const checks = BILLING_ACCOUNTS.map(async (acc) => {
    const expectedTable = `gcp_billing_export_v1_${acc.id.replace(/-/g, '_')}`;
    try {
      const dataset = bigquery.dataset(acc.dataset, { projectId: acc.exportProject });
      const [tables] = await dataset.getTables();
      const found = tables.find((t) => t.id === expectedTable);
      if (found) {
        return {
          ...acc,
          bqStatus: 'ready',
          bqError: null,
          tableRef: `\`${acc.exportProject}.${acc.dataset}.${expectedTable}\``,
        };
      }
      return {
        ...acc,
        bqStatus: 'pending',
        bqError: null,
        tableRef: null,
      };
    } catch (err) {
      console.error(`BigQuery dataset check failed for ${acc.exportProject}:`, err?.message);
      return {
        ...acc,
        bqStatus: 'error',
        bqError: 'Dataset access error',
        tableRef: null,
      };
    }
  });
  return Promise.all(checks);
}

async function queryBillingData(readyAccounts, invoiceMonth, prevInvoiceMonth, prevCutoffDate) {
  if (readyAccounts.length === 0) {
    return {
      projectRows: [],
      dailyRows: [],
      serviceRows: [],
      prevProjectRows: [],
      prevDailyRows: [],
    };
  }

  const makeBaseSelects = (monthParam) =>
    readyAccounts
      .map(
        (a) => `
      SELECT
        billing_account_id,
        COALESCE(project.name, '[Account-level / Unallocated]') AS project_name,
        COALESCE(project.id, '-') AS project_id,
        COALESCE(service.description, 'Other') AS service_name,
        DATE(usage_start_time, 'Asia/Bangkok') AS usage_date,
        currency,
        cost,
        IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0) AS credit_amt
      FROM ${a.tableRef}
      WHERE invoice.month = ${monthParam}`
      )
      .join('\nUNION ALL\n');

  const baseSelects = makeBaseSelects('@invoiceMonth');
  const prevBaseSelects = makeBaseSelects('@prevInvoiceMonth');

  const projectSql = `
    WITH combined AS (${baseSelects})
    SELECT
      billing_account_id,
      project_name,
      project_id,
      currency,
      ROUND(SUM(cost), 2) AS gross_cost,
      ROUND(SUM(credit_amt), 2) AS credits,
      ROUND(SUM(cost) + SUM(credit_amt), 2) AS net_cost
    FROM combined
    GROUP BY billing_account_id, project_name, project_id, currency
    HAVING ABS(net_cost) > 0 OR ABS(gross_cost) > 0
    ORDER BY net_cost DESC
  `;

  const dailySql = `
    WITH combined AS (${baseSelects})
    SELECT
      FORMAT_DATE('%Y-%m-%d', usage_date) AS usage_date,
      billing_account_id,
      currency,
      ROUND(SUM(cost) + SUM(credit_amt), 2) AS net_cost
    FROM combined
    GROUP BY usage_date, billing_account_id, currency
    ORDER BY usage_date ASC
  `;

  const serviceSql = `
    WITH combined AS (${baseSelects})
    SELECT
      service_name,
      billing_account_id,
      project_id,
      project_name,
      currency,
      ROUND(SUM(cost) + SUM(credit_amt), 2) AS net_cost
    FROM combined
    GROUP BY service_name, billing_account_id, project_id, project_name, currency
    HAVING ABS(net_cost) > 0.01
    ORDER BY net_cost DESC
    LIMIT 300
  `;

  const prevProjectSql = `
    WITH combined AS (${prevBaseSelects})
    SELECT
      billing_account_id,
      project_id,
      currency,
      ROUND(SUM(cost) + SUM(credit_amt), 2) AS net_cost
    FROM combined
    WHERE usage_date <= DATE(@prevCutoffDate)
    GROUP BY billing_account_id, project_id, currency
    HAVING ABS(net_cost) > 0
  `;

  const prevDailySql = `
    WITH combined AS (${prevBaseSelects})
    SELECT
      FORMAT_DATE('%Y-%m-%d', usage_date) AS usage_date,
      currency,
      ROUND(SUM(cost) + SUM(credit_amt), 2) AS net_cost
    FROM combined
    WHERE usage_date <= DATE(@prevCutoffDate)
    GROUP BY usage_date, currency
    ORDER BY usage_date ASC
  `;

  const curParams = { invoiceMonth };
  const prevParams = { prevInvoiceMonth, prevCutoffDate };

  const [projectRes, dailyRes, serviceRes, prevProjectRes, prevDailyRes] = await Promise.all([
    bigquery.query({ query: projectSql, params: curParams, location: 'US' }),
    bigquery.query({ query: dailySql, params: curParams, location: 'US' }),
    bigquery.query({ query: serviceSql, params: curParams, location: 'US' }),
    bigquery.query({ query: prevProjectSql, params: prevParams, location: 'US' }),
    bigquery.query({ query: prevDailySql, params: prevParams, location: 'US' }),
  ]);

  return {
    projectRows: projectRes[0] || [],
    dailyRows: dailyRes[0] || [],
    serviceRows: serviceRes[0] || [],
    prevProjectRows: prevProjectRes[0] || [],
    prevDailyRows: prevDailyRes[0] || [],
  };
}

// Minimal unauthenticated liveness check (leaks zero internal metadata)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/me', requireGoogleAuth, (req, res) => {
  res.json({ user: req.user, allowedDomains: ALLOWED_DOMAINS });
});

app.get('/api/snapshot', requireGoogleAuth, (_req, res) => {
  res.json(snapshotData);
});

const DEFAULT_ACCOUNT_TAGS = {
  '011C29-A633B9-8DEEFC': [
    {
      id: 'opt_gsb_20261221',
      label: 'gsb-project-prod: ปิด Billing',
      detail: 'ลบ Cloud Armor 4 ตัว + Static IP + ปิด Firestore Backup + Disable Billing',
      savedThb: 1200,
      date: '2026-12-21',
      createdBy: 'benz@scoutout.net',
    },
  ],
};

app.get('/api/accounts/tags', requireGoogleAuth, async (_req, res) => {
  try {
    const file = ktcBucket.file('config/account-tags.json');
    const [exists] = await file.exists();
    if (!exists) {
      return res.json({ tagsByAccount: DEFAULT_ACCOUNT_TAGS });
    }
    const [buf] = await file.download();
    const parsed = JSON.parse(buf.toString('utf8'));
    return res.json({
      tagsByAccount:
        parsed && typeof parsed.tagsByAccount === 'object' && parsed.tagsByAccount !== null
          ? parsed.tagsByAccount
          : DEFAULT_ACCOUNT_TAGS,
    });
  } catch (err) {
    console.error('Error loading account tags:', err);
    return res.status(500).json({ error: 'Failed to load optimization tags' });
  }
});

app.put('/api/accounts/tags', requireGoogleAuth, async (req, res) => {
  try {
    const raw = req.body?.tagsByAccount;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return res.status(400).json({ error: 'Invalid tagsByAccount payload.' });
    }

    const sanitized = {};
    for (const [accId, list] of Object.entries(raw)) {
      if (!BILLING_ACCOUNT_MAP[accId] || !Array.isArray(list)) continue;
      sanitized[accId] = list
        .slice(0, 30)
        .map((t) => ({
          id: String(t.id || '').trim().slice(0, 64) || `opt_${Date.now()}`,
          label: String(t.label || '').trim().slice(0, 100),
          detail: String(t.detail || '').trim().slice(0, 240),
          savedThb: Number.isFinite(Number(t.savedThb)) && Number(t.savedThb) > 0
            ? Math.round(Number(t.savedThb) * 100) / 100
            : 0,
          date: String(t.date || new Date().toISOString().slice(0, 10)).slice(0, 20),
          createdBy: String(t.createdBy || req.user.email).slice(0, 100),
        }))
        .filter((t) => t.label.length > 0);
    }

    const record = {
      tagsByAccount: sanitized,
      updatedAt: new Date().toISOString(),
      updatedBy: req.user.email,
    };

    const file = ktcBucket.file('config/account-tags.json');
    await file.save(JSON.stringify(record, null, 2), {
      contentType: 'application/json',
      resumable: false,
    });

    return res.json({ tagsByAccount: sanitized });
  } catch (err) {
    console.error('Error saving account tags:', err);
    return res.status(500).json({ error: 'Failed to save optimization tags' });
  }
});

app.get('/api/ktc/groups', requireGoogleAuth, async (_req, res) => {
  try {
    const file = ktcBucket.file('config/groups.json');
    const [exists] = await file.exists();
    if (!exists) {
      return res.json({ groups: [] });
    }
    const [buf] = await file.download();
    const parsed = JSON.parse(buf.toString('utf8'));
    return res.json({ groups: Array.isArray(parsed.groups) ? parsed.groups : [] });
  } catch (err) {
    console.error('Error loading KTC groups:', err);
    return res.status(500).json({ error: 'Failed to load custom groups' });
  }
});

app.put('/api/ktc/groups', requireGoogleAuth, async (req, res) => {
  try {
    const rawGroups = req.body?.groups;
    if (!Array.isArray(rawGroups) || rawGroups.length > 50) {
      return res.status(400).json({ error: 'Invalid groups payload (max 50 groups).' });
    }
    const sanitized = rawGroups
      .map((g) => ({
        id: String(g.id || '').trim().slice(0, 64) || `grp_${Date.now()}`,
        name: String(g.name || '').trim().slice(0, 80),
        color: /^#[0-9a-fA-F]{6}$/.test(String(g.color || '')) ? String(g.color) : '#4f46e5',
        items: Array.isArray(g.items)
          ? Array.from(new Set(g.items.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 500)
          : [],
      }))
      .filter((g) => g.name.length > 0);

    const record = {
      groups: sanitized,
      updatedAt: new Date().toISOString(),
      updatedBy: req.user.email,
    };

    const file = ktcBucket.file('config/groups.json');
    await file.save(JSON.stringify(record, null, 2), {
      contentType: 'application/json',
      resumable: false,
    });

    return res.json({ groups: sanitized });
  } catch (err) {
    console.error('Error saving KTC groups:', err);
    return res.status(500).json({ error: 'Failed to save custom groups' });
  }
});

app.get('/api/ktc/months', requireGoogleAuth, async (_req, res) => {
  try {
    const [files] = await ktcBucket.getFiles({ prefix: 'statements/' });
    const monthSummaries = [];

    for (const f of files) {
      const m = f.name.match(/^statements\/(\d{6})\.json$/);
      if (!m) continue;
      try {
        const [buf] = await f.download();
        const parsed = JSON.parse(buf.toString('utf8'));
        monthSummaries.push({
          month: parsed.month || m[1],
          filename: parsed.filename,
          format_detected: parsed.format_detected,
          source: 'uploaded',
          uploadedAt: parsed.uploadedAt,
          uploadedBy: parsed.uploadedBy,
          gcp_total_thb: parsed.gcp_total_thb,
          non_gcp_total_thb: parsed.non_gcp_total_thb,
          grand_total_thb: parsed.grand_total_thb,
          items_count: parsed.items_count,
        });
      } catch (e) {
        console.warn(`Skipping unreadable KTC statement ${f.name}:`, e?.message);
      }
    }

    if (!monthSummaries.some((x) => x.month === '202612')) {
      const def = getDefaultDec2026Statement();
      monthSummaries.push({
        month: def.month,
        filename: def.filename,
        format_detected: def.format_detected,
        source: def.source,
        uploadedAt: def.uploadedAt,
        uploadedBy: def.uploadedBy,
        gcp_total_thb: def.gcp_total_thb,
        non_gcp_total_thb: def.non_gcp_total_thb,
        grand_total_thb: def.grand_total_thb,
        items_count: def.items_count,
      });
    }

    monthSummaries.sort((a, b) => b.month.localeCompare(a.month));
    res.json({ months: monthSummaries });
  } catch (err) {
    console.error('Error listing KTC months:', err);
    res.status(500).json({ error: 'Failed to list KTC statements' });
  }
});

app.get('/api/ktc/:month', requireGoogleAuth, async (req, res) => {
  try {
    const month = String(req.params.month || '').trim();
    if (!/^\d{6}$/.test(month)) {
      return res.status(400).json({ error: 'Invalid month format. Expected YYYYMM.' });
    }

    const file = ktcBucket.file(`statements/${month}.json`);
    const [exists] = await file.exists();
    if (exists) {
      const [buf] = await file.download();
      const parsed = JSON.parse(buf.toString('utf8'));
      return res.json({ ...parsed, source: 'uploaded' });
    }

    if (month === '202612') {
      return res.json(getDefaultDec2026Statement());
    }

    return res.status(404).json({ error: `No KTC statement uploaded for ${month}` });
  } catch (err) {
    console.error('Error reading KTC statement:', err);
    res.status(500).json({ error: 'Failed to load KTC statement' });
  }
});

app.get('/api/ktc/:month/excel', requireGoogleAuth, async (req, res) => {
  try {
    const month = String(req.params.month || '').trim();
    if (!/^\d{6}$/.test(month)) {
      return res.status(400).json({ error: 'Invalid month format. Expected YYYYMM.' });
    }

    let statement = null;
    const file = ktcBucket.file(`statements/${month}.json`);
    const [exists] = await file.exists();
    if (exists) {
      const [buf] = await file.download();
      statement = JSON.parse(buf.toString('utf8'));
    } else if (month === '202612') {
      statement = getDefaultDec2026Statement();
    }

    if (!statement) {
      return res.status(404).json({ error: `No KTC statement found for ${month}` });
    }

    let customGroups = [];
    try {
      const grpFile = ktcBucket.file('config/groups.json');
      const [grpExists] = await grpFile.exists();
      if (grpExists) {
        const [grpBuf] = await grpFile.download();
        const parsedGrp = JSON.parse(grpBuf.toString('utf8'));
        if (Array.isArray(parsedGrp.groups)) customGroups = parsedGrp.groups;
      }
    } catch {
      // ignore optional groups read error
    }

    const buffer = await buildKtcWorkbook(statement, customGroups);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="KTC_Statement_${month}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('Error exporting KTC Excel:', err);
    return res.status(500).json({ error: 'Failed to export KTC Excel file' });
  }
});

app.post('/api/ktc/upload', requireGoogleAuth, (req, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr.message || 'Invalid file upload' });
    }
    try {
      const month = String(req.body?.month || '').trim();
      if (!/^\d{6}$/.test(month)) {
        return res.status(400).json({ error: 'Invalid month format. Expected YYYYMM (e.g. 202701).' });
      }
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'Please select a KTC statement file (.pdf, .xlsx, .csv).' });
      }

      const safeFilename = path.basename(req.file.originalname || `ktc-${month}`).replace(/[^\w.\- ()]/g, '_');
      const password = req.body?.password ? String(req.body.password) : undefined;
      const notes = req.body?.notes ? String(req.body.notes).slice(0, 300) : '';

      const parsed = await parseKtcFile({
        buffer: req.file.buffer,
        filename: safeFilename,
        month,
        password,
      });

      const record = {
        ...parsed,
        notes,
        source: 'uploaded',
        uploadedAt: new Date().toISOString(),
        uploadedBy: req.user.email,
      };

      const file = ktcBucket.file(`statements/${month}.json`);
      await file.save(JSON.stringify(record, null, 2), {
        contentType: 'application/json',
        resumable: false,
      });

      return res.json(record);
    } catch (err) {
      console.error('Error parsing/saving KTC upload:', err?.message);
      return res.status(400).json({ error: err?.message || 'Failed to parse KTC statement file' });
    }
  });
});

app.delete('/api/ktc/:month', requireGoogleAuth, async (req, res) => {
  try {
    const month = String(req.params.month || '').trim();
    if (!/^\d{6}$/.test(month)) {
      return res.status(400).json({ error: 'Invalid month format. Expected YYYYMM.' });
    }
    const file = ktcBucket.file(`statements/${month}.json`);
    const [exists] = await file.exists();
    if (!exists) {
      return res.status(404).json({ error: 'No uploaded statement found for this month.' });
    }
    await file.delete();
    return res.json({ ok: true, deleted: month });
  } catch (err) {
    console.error('Error deleting KTC statement:', err);
    return res.status(500).json({ error: 'Failed to delete KTC statement' });
  }
});

async function getBillingPayload(rawMonth, fx, forceRefresh = false) {
  const cacheKey = `${rawMonth}:${fx.toFixed(4)}`;
  const cached = responseCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { ...cached.payload, cached: true };
  }

  const cutoffInfo = getCutoffInfo(rawMonth);
  const discovered = await discoverTables();
  const readyAccounts = discovered.filter((a) => a.bqStatus === 'ready');
  const { projectRows, dailyRows, serviceRows, prevProjectRows, prevDailyRows } =
    await queryBillingData(
      readyAccounts,
      rawMonth,
      cutoffInfo.prevMonth,
      cutoffInfo.prevCutoffDate
    );

  // Build previous month same-period project & account maps
  const prevProjMap = new Map();
  const prevAccOrigMap = new Map();
  const prevAccThbMap = new Map();
  for (const r of prevProjectRows) {
    const key = `${r.billing_account_id}:${r.project_id}`;
    const orig = Number(r.net_cost) || 0;
    const thb = toThb(orig, r.currency, fx);
    prevProjMap.set(key, Math.round(((prevProjMap.get(key) || 0) + thb) * 100) / 100);
    prevAccOrigMap.set(
      r.billing_account_id,
      Math.round(((prevAccOrigMap.get(r.billing_account_id) || 0) + orig) * 100) / 100
    );
    prevAccThbMap.set(
      r.billing_account_id,
      Math.round(((prevAccThbMap.get(r.billing_account_id) || 0) + thb) * 100) / 100
    );
  }
  const prevTotalThb =
    Math.round(Array.from(prevProjMap.values()).reduce((s, v) => s + v, 0) * 100) / 100;

  const projects = projectRows
    .map((r) => {
      const acc = BILLING_ACCOUNT_MAP[r.billing_account_id];
      const gross = Number(r.gross_cost) || 0;
      const credits = Number(r.credits) || 0;
      const net = Number(r.net_cost) || 0;
      const estThb = Math.round(toThb(net, r.currency, fx) * 100) / 100;
      const pKey = `${r.billing_account_id}:${r.project_id}`;
      const prevEstThb = prevProjMap.has(pKey) ? prevProjMap.get(pKey) : null;
      const momDiffThb =
        prevEstThb !== null ? Math.round((estThb - prevEstThb) * 100) / 100 : null;
      const momDiffPct =
        prevEstThb !== null && prevEstThb > 0
          ? Math.round(((estThb - prevEstThb) / prevEstThb) * 1000) / 10
          : null;
      return {
        billing_account_id: r.billing_account_id,
        billing_account_name: acc?.name || r.billing_account_id,
        project_name: r.project_name,
        project_id: r.project_id,
        currency: r.currency,
        gross_cost: gross,
        credits,
        net_cost: net,
        est_thb: estThb,
        prev_est_thb: prevEstThb,
        mom_diff_thb: momDiffThb,
        mom_diff_pct: momDiffPct,
        source: 'bigquery',
      };
    })
    .sort((a, b) => b.est_thb - a.est_thb);

  const liveTotalThb = Math.round(projects.reduce((s, p) => s + p.est_thb, 0) * 100) / 100;
  const liveGrossThb =
    Math.round(projects.reduce((s, p) => s + toThb(p.gross_cost, p.currency, fx), 0) * 100) / 100;
  const liveCreditsThb =
    Math.round(projects.reduce((s, p) => s + toThb(p.credits, p.currency, fx), 0) * 100) / 100;

  for (const p of projects) {
    p.share_pct = liveTotalThb > 0 ? Math.round((p.est_thb / liveTotalThb) * 1000) / 10 : 0;
  }

  const dailyMap = new Map();
  for (const r of dailyRows) {
    const date = r.usage_date;
    const thb = toThb(r.net_cost, r.currency, fx);
    const accName = BILLING_ACCOUNT_MAP[r.billing_account_id]?.name || r.billing_account_id;
    if (!dailyMap.has(date)) {
      dailyMap.set(date, { date, total_thb: 0, by_account: {} });
    }
    const entry = dailyMap.get(date);
    entry.total_thb = Math.round((entry.total_thb + thb) * 100) / 100;
    entry.by_account[accName] = Math.round(((entry.by_account[accName] || 0) + thb) * 100) / 100;
  }
  const dailyTrend = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  // Build Day-of-Month aligned comparison (Current Month vs Previous Month Same Period)
  const curMonthPrefix = `${rawMonth.slice(0, 4)}-${rawMonth.slice(4, 6)}-`;
  const prevMonthPrefix = `${cutoffInfo.prevMonth.slice(0, 4)}-${cutoffInfo.prevMonth.slice(4, 6)}-`;

  const curByDay = new Map();
  for (const d of dailyTrend) {
    if (d.date.startsWith(curMonthPrefix)) {
      const dayNum = Number(d.date.slice(8, 10));
      curByDay.set(dayNum, Math.round(((curByDay.get(dayNum) || 0) + d.total_thb) * 100) / 100);
    }
  }
  const prevByDay = new Map();
  for (const r of prevDailyRows) {
    if (r.usage_date.startsWith(prevMonthPrefix)) {
      const dayNum = Number(r.usage_date.slice(8, 10));
      const thb = toThb(r.net_cost, r.currency, fx);
      prevByDay.set(dayNum, Math.round(((prevByDay.get(dayNum) || 0) + thb) * 100) / 100);
    }
  }

  const dailyCompare = [];
  for (let day = 1; day <= cutoffInfo.cutoffDay; day++) {
    dailyCompare.push({
      day,
      label: `Day ${day}`,
      current_thb: curByDay.get(day) ?? 0,
      prev_thb: prevByDay.get(day) ?? 0,
    });
  }

  const momDiffThb = Math.round((liveTotalThb - prevTotalThb) * 100) / 100;
  const momDiffPct =
    prevTotalThb > 0 ? Math.round(((liveTotalThb - prevTotalThb) / prevTotalThb) * 1000) / 10 : null;

  const comparison = {
    prev_month: cutoffInfo.prevMonth,
    cutoff_day: cutoffInfo.cutoffDay,
    period_label: cutoffInfo.periodLabel,
    has_prev_data: prevTotalThb > 0,
    prev_total_thb: prevTotalThb,
    current_total_thb: liveTotalThb,
    diff_thb: momDiffThb,
    diff_pct: momDiffPct,
    daily_compare: dailyCompare,
  };

  const serviceMap = new Map();
  const projectServicesMap = new Map();
  for (const r of serviceRows) {
    const thb = Math.round(toThb(r.net_cost, r.currency, fx) * 100) / 100;
    if (!serviceMap.has(r.service_name)) {
      serviceMap.set(r.service_name, { service: r.service_name, total_thb: 0, projects: new Set() });
    }
    const sEntry = serviceMap.get(r.service_name);
    sEntry.total_thb = Math.round((sEntry.total_thb + thb) * 100) / 100;
    sEntry.projects.add(r.project_id);

    const pKey = `${r.billing_account_id}:${r.project_id}`;
    if (!projectServicesMap.has(pKey)) {
      projectServicesMap.set(pKey, []);
    }
    projectServicesMap.get(pKey).push({
      service: r.service_name,
      currency: r.currency,
      net_cost: Number(r.net_cost) || 0,
      est_thb: thb,
    });
  }

  const services = Array.from(serviceMap.values())
    .map((s) => ({
      service: s.service,
      total_thb: s.total_thb,
      projects_count: s.projects.size,
      share_pct: liveTotalThb > 0 ? Math.round((s.total_thb / liveTotalThb) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total_thb - a.total_thb);

  for (const p of projects) {
    const pKey = `${p.billing_account_id}:${p.project_id}`;
    p.top_services = (projectServicesMap.get(pKey) || [])
      .sort((a, b) => b.est_thb - a.est_thb)
      .slice(0, 8);
  }

  const snapAccById = Object.fromEntries(
    (snapshotData.billing_account_summary || []).map((s) => [s.billing_account_id, s])
  );

  const accounts = discovered.map((acc) => {
    const accProjects = projects.filter((p) => p.billing_account_id === acc.id);
    const liveNetOrig = Math.round(accProjects.reduce((s, p) => s + p.net_cost, 0) * 100) / 100;
    const liveNetThb = Math.round(accProjects.reduce((s, p) => s + p.est_thb, 0) * 100) / 100;
    const budgetThb = Math.round(toThb(acc.monthlyBudget, acc.currency, fx) * 100) / 100;
    const snap = rawMonth === '202612' ? snapAccById[acc.id] : null;
    const effectiveOrig = acc.bqStatus === 'ready' ? liveNetOrig : (snap?.dec_live_orig ?? 0);
    const effectiveThb = Math.round(toThb(effectiveOrig, acc.currency, fx) * 100) / 100;
    const budgetUsagePct =
      acc.monthlyBudget > 0 ? Math.round((effectiveOrig / acc.monthlyBudget) * 1000) / 10 : 0;

    const prevNetOrig = prevAccOrigMap.has(acc.id) ? prevAccOrigMap.get(acc.id) : null;
    const prevNetThb = prevAccThbMap.has(acc.id) ? prevAccThbMap.get(acc.id) : null;
    const momDiffThb =
      prevNetThb !== null ? Math.round((effectiveThb - prevNetThb) * 100) / 100 : null;
    const momDiffPct =
      prevNetThb !== null && prevNetThb > 0
        ? Math.round(((effectiveThb - prevNetThb) / prevNetThb) * 1000) / 10
        : null;

    return {
      id: acc.id,
      name: acc.name,
      currency: acc.currency,
      exportProject: acc.exportProject,
      dataset: acc.dataset,
      monthlyBudget: acc.monthlyBudget,
      monthlyBudgetThb: budgetThb,
      bqStatus: acc.bqStatus,
      bqError: acc.bqError,
      liveNetOrig,
      liveNetThb,
      prevNetOrig,
      prevNetThb,
      momDiffThb,
      momDiffPct,
      projectCount: accProjects.length,
      snapshotDecOrig: snap?.dec_live_orig ?? null,
      snapshotDecThb: snap ? Math.round(toThb(snap.dec_live_orig, acc.currency, fx) * 100) / 100 : null,
      snapshotForecastOrig: snap?.dec_forecast_orig ?? null,
      effectiveOrig,
      effectiveThb,
      budgetUsagePct,
    };
  });

  const totalBudgetThb = Math.round(accounts.reduce((s, a) => s + a.monthlyBudgetThb, 0) * 100) / 100;
  const hybridTotalThb = Math.round(accounts.reduce((s, a) => s + a.effectiveThb, 0) * 100) / 100;

  const readyIds = new Set(readyAccounts.map((a) => a.id));
  const accNameToId = Object.fromEntries(BILLING_ACCOUNTS.map((a) => [a.name, a.id]));
  const snapshotPendingProjects =
    rawMonth === '202612'
      ? (snapshotData.dec_live_projects || [])
          .filter((sp) => !readyIds.has(accNameToId[sp.billing_account_name]))
          .map((sp) => {
            const estThb = Math.round(toThb(sp.net_cost, sp.currency, fx) * 100) / 100;
            return {
              billing_account_id: accNameToId[sp.billing_account_name] || '-',
              billing_account_name: sp.billing_account_name,
              project_name: sp.project_name,
              project_id: sp.project_id,
              currency: sp.currency,
              gross_cost: sp.net_cost,
              credits: 0,
              net_cost: sp.net_cost,
              est_thb: estThb,
              source: 'snapshot_dec20',
              top_services: [],
            };
          })
      : [];

  const payload = {
    month: rawMonth,
    fx,
    fetchedAt: new Date().toISOString(),
    cached: false,
    quotaProject: QUOTA_PROJECT,
    totals: {
      live_total_thb: liveTotalThb,
      live_gross_thb: liveGrossThb,
      live_credits_thb: liveCreditsThb,
      hybrid_total_thb: hybridTotalThb,
      total_budget_thb: totalBudgetThb,
      ready_count: readyAccounts.length,
      pending_count: discovered.filter((a) => a.bqStatus === 'pending').length,
      error_count: discovered.filter((a) => a.bqStatus === 'error').length,
      total_accounts: BILLING_ACCOUNTS.length,
    },
    accounts,
    projects,
    snapshotPendingProjects,
    dailyTrend,
    comparison,
    services,
    snapshot: snapshotData,
  };

  responseCache.set(cacheKey, { ts: Date.now(), payload });
  return payload;
}

app.get('/api/export/excel', requireGoogleAuth, async (req, res) => {
  try {
    const rawMonth = String(req.query.month || getCurrentInvoiceMonth()).trim();
    if (!/^\d{6}$/.test(rawMonth)) {
      return res.status(400).json({ error: 'Invalid month format. Expected YYYYMM.' });
    }
    const parsedFx = req.query.fx !== undefined ? Number(req.query.fx) : DEFAULT_FX_USD_TO_THB;
    const fx = Number.isFinite(parsedFx) && parsedFx > 0 ? parsedFx : DEFAULT_FX_USD_TO_THB;
    const mode = req.query.mode === 'live' ? 'live' : 'hybrid';

    const payload = await getBillingPayload(rawMonth, fx, false);
    const buffer = await buildBillingWorkbook(payload, mode);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="GCP_Billing_Monitor_${rawMonth}.xlsx"`
    );
    return res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('Error exporting billing Excel:', err);
    return res.status(500).json({ error: 'Failed to export Excel report' });
  }
});

app.get('/api/billing', requireGoogleAuth, async (req, res) => {
  try {
    const rawMonth = String(req.query.month || getCurrentInvoiceMonth()).trim();
    if (!/^\d{6}$/.test(rawMonth)) {
      return res.status(400).json({ error: 'Invalid month format. Expected YYYYMM.' });
    }

    const parsedFx = req.query.fx !== undefined ? Number(req.query.fx) : DEFAULT_FX_USD_TO_THB;
    const fx = Number.isFinite(parsedFx) && parsedFx > 0 ? parsedFx : DEFAULT_FX_USD_TO_THB;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    const payload = await getBillingPayload(rawMonth, fx, forceRefresh);
    return res.json(payload);
  } catch (err) {
    console.error('Error in /api/billing:', err);
    res.status(500).json({
      error: 'Failed to query billing data. Please try again.',
    });
  }
});

const PORT = Number(process.env.PORT) || 8080;
app.listen(PORT, () => {
  console.log(`GCP Billing Monitor API listening on port ${PORT} (auth: Google @${ALLOWED_DOMAINS.join(',')})`);
});
