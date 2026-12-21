# GCP Billing Monitoring (ScoutOut & PhoneNow)

Centralized monitoring and reporting for all **12 active Google Cloud Billing Accounts** under `benz@scoutout.net` (Org `124866542600` / `scoutout.net`).

## Files in This Project
- **`gcp_billing_monitor.py`** — CLI script that queries all 12 BigQuery Billing Exports via `bq` CLI, aggregates per-project net cost (cost + credits), converts USD to THB, and optionally exports Excel (`--excel`).
- **`GCP_Billing_Breakdown_Dec2026.xlsx`** — Reconciled KTC credit card statement (19 Nov – 19 Dec 2026, total ฿157,497.95: GCP ฿135,595.89 + Non-GCP ฿21,902.06) matched against GCP Cost Tables & Invoices.

## GCP Setup Already Completed
1. **Monitoring / Quota Project:** `scoutout-billing-monitor` (linked to `ScoutOut Main Billing` `004783-96F25F-DD0CD1`, with `bigquery.googleapis.com` and `billingbudgets.googleapis.com` enabled).
2. **BigQuery Standard Usage Cost Export (Location: `US`):** Enabled on all **12 active Billing Accounts** (each exporting to `billing_export` inside one of its own linked projects):

| Billing Account | Billing Account ID | Currency | Export Project | Dataset | Monthly Budget Alert |
| :--- | :--- | :---: | :--- | :--- | ---: |
| PhoneNow | `01F02A-15DF13-588D17` | USD | `phonenow-prod` | `billing_export` | $3,500 |
| Phonenow-Incover | `01B626-51FF58-C625F8` | THB | `phonesure-fix-prod` | `billing_export` | ฿30,000 |
| ScoutOut MVP Billing | `018BC6-ABC592-05B7FA` | USD | `scoutout-mang-prod` | `billing_export` | $500 |
| Firebase Payment | `011C29-A633B9-8DEEFC` | THB | `gsb-project-prod` | `billing_export` | ฿3,000 |
| ScoutOut-CPF | `016442-A8A901-DB2FDE` | THB | `cpf-chatbot-prod` | `billing_export` | ฿2,500 |
| hr9 project | `01748A-BC7EAA-C9722D` | THB | `hr9-v2-test` | `billing_export` | ฿3,500 |
| ScoutOut Partners Project | `01A37E-F0689D-564090` | THB | `reeracoen-test` | `billing_export` | ฿2,000 |
| ScoutOut-Reeracoen | `01E22D-9B80F4-36865D` | THB | `reeracoen-prod` | `billing_export` | ฿1,500 |
| ScoutOut-CRC-Projects | `0167FF-EA372B-E4ACDD` | THB | `crc-recruit` | `billing_export` | ฿1,000 |
| ScoutOut-Main | `015E33-392022-DB419D` | USD | `scoutout-domain-host` | `billing_export` | $50 |
| ScoutOut-JobNOW | `01CA27-071FEF-A90B65` | USD | `scoutout-jobnow-chatbot-spdhxm` | `billing_export` | $50 |
| ScoutOut Talent Search | `015983-2A53C5-DBFD60` | THB | `scoutout-talent-search` | `billing_export` | ฿1,000 |

3. **Monthly Budget Alerts:** Configured on all 12 Billing Accounts (email alerts at 50%, 80%, 100% actual spend + 100% forecasted spend).

## Quick Usage
```bash
python3 gcp_billing_monitor.py              # Current month
python3 gcp_billing_monitor.py 202612       # Specific invoice month (YYYYMM)
python3 gcp_billing_monitor.py 202612 --excel
```

## Next Step (Web Dashboard)
Build a **Vite.js** web dashboard (with a lightweight backend API or Cloud Function querying the 12 BigQuery `billing_export` tables via `scoutout-billing-monitor`) to visualize per-project and per-billing-account spend in real time.
