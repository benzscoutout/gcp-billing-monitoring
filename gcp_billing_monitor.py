#!/usr/bin/env python3
"""
GCP Billing Monitor — Query all 12 Billing Accounts from their BigQuery Billing Exports
and optionally export a clean Excel report.

Usage:
    python3 gcp_billing_monitor.py                  # Current month (YYYYMM)
    python3 gcp_billing_monitor.py 202612           # Specific invoice month
    python3 gcp_billing_monitor.py 202612 --excel   # Also export Excel report
"""

import argparse
import datetime
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

QUOTA_PROJECT = "scoutout-billing-monitor"
DEFAULT_FX_USD_TO_THB = 34.72

# Each Billing Account exports to `billing_export` in one of its own linked projects (US)
EXPORT_SOURCES = [
    ("01F02A-15DF13-588D17", "PhoneNow", "phonenow-prod", "billing_export"),
    ("01B626-51FF58-C625F8", "Phonenow-Incover", "phonesure-fix-prod", "billing_export"),
    ("018BC6-ABC592-05B7FA", "ScoutOut MVP Billing", "scoutout-mang-prod", "billing_export"),
    ("011C29-A633B9-8DEEFC", "Firebase Payment", "gsb-project-prod", "billing_export"),
    ("016442-A8A901-DB2FDE", "ScoutOut-CPF", "cpf-chatbot-prod", "billing_export"),
    ("01748A-BC7EAA-C9722D", "hr9 project", "hr9-v2-test", "billing_export"),
    ("01A37E-F0689D-564090", "ScoutOut Partners Project", "reeracoen-test", "billing_export"),
    ("01E22D-9B80F4-36865D", "ScoutOut-Reeracoen", "reeracoen-prod", "billing_export"),
    ("0167FF-EA372B-E4ACDD", "ScoutOut-CRC-Projects", "crc-recruit", "billing_export"),
    ("015E33-392022-DB419D", "ScoutOut-Main", "scoutout-domain-host", "billing_export"),
    ("01CA27-071FEF-A90B65", "ScoutOut-JobNOW", "scoutout-jobnow-chatbot-spdhxm", "billing_export"),
    ("015983-2A53C5-DBFD60", "ScoutOut Talent Search", "scoutout-talent-search", "billing_export"),
]

BILLING_ACCOUNT_NAMES = {ba_id: name for ba_id, name, _, _ in EXPORT_SOURCES}


def discover_ready_tables() -> tuple[list[tuple[str, str]], list[str]]:
    """Find which billing accounts already have gcp_billing_export_v1_* tables populated."""
    def check_source(src):
        ba_id, ba_name, pid, dataset = src
        expected_table = f"gcp_billing_export_v1_{ba_id.replace('-', '_')}"
        res = subprocess.run(
            ["bq", "ls", "--format=json", f"{pid}:{dataset}"],
            capture_output=True, text=True
        )
        if res.returncode != 0 or not res.stdout.strip():
            return (None, ba_name)
        try:
            tables = json.loads(res.stdout)
        except json.JSONDecodeError:
            return (None, ba_name)
        for t in tables:
            tid = t.get("tableReference", {}).get("tableId", "")
            if tid == expected_table:
                return ((ba_name, f"`{pid}.{dataset}.{tid}`"), None)
        return (None, ba_name)

    with ThreadPoolExecutor(max_workers=6) as ex:
        results = list(ex.map(check_source, EXPORT_SOURCES))

    ready = [r[0] for r in results if r[0] is not None]
    pending = [r[1] for r in results if r[1] is not None]
    return ready, pending


def query_billing(invoice_month: str) -> tuple[list[dict], list[str], list[str]]:
    ready, pending = discover_ready_tables()
    if not ready:
        return [], [], pending

    unions = "\nUNION ALL\n".join(
        f"""SELECT
          billing_account_id,
          COALESCE(project.name, '[Account-level / Unallocated]') AS project_name,
          COALESCE(project.id, '-') AS project_id,
          currency,
          cost,
          IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0) AS credit_amt
        FROM {table_ref}
        WHERE invoice.month = '{invoice_month}'"""
        for _, table_ref in ready
    )

    sql = f"""
    WITH combined AS (
      {unions}
    )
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
    """
    cmd = [
        "bq", "query",
        f"--project_id={QUOTA_PROJECT}",
        "--use_legacy_sql=false",
        "--format=json",
        "--max_rows=500",
        sql,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        err = res.stderr.strip() or res.stdout.strip()
        print(f"BigQuery error:\n{err}", file=sys.stderr)
        sys.exit(1)

    rows = json.loads(res.stdout) if res.stdout.strip() else []
    return rows, [name for name, _ in ready], pending


def print_table(rows: list[dict], invoice_month: str, fx_rate: float, ready_names: list[str], pending_names: list[str]):
    print(f"\n=== GCP Billing Summary (Invoice Month: {invoice_month}) ===")
    print(f"Populated exports ({len(ready_names)}/12): {', '.join(ready_names) or 'None'}")
    if pending_names:
        print(f"Waiting for first BigQuery export ({len(pending_names)}/12): {', '.join(pending_names)}")

    if not rows:
        print(f"\nNo billing rows found for invoice month {invoice_month}.\n")
        return []

    enriched = []
    for r in rows:
        ba_id = r["billing_account_id"]
        ba_name = BILLING_ACCOUNT_NAMES.get(ba_id, ba_id)
        curr = r["currency"]
        net = float(r["net_cost"])
        est_thb = net * fx_rate if curr == "USD" else net
        enriched.append({
            **r,
            "billing_account_name": ba_name,
            "gross_cost": float(r["gross_cost"]),
            "credits": float(r["credits"]),
            "net_cost": net,
            "est_thb": round(est_thb, 2),
        })

    enriched.sort(key=lambda x: x["est_thb"], reverse=True)
    total_thb = sum(x["est_thb"] for x in enriched)

    print(f"\n{'Billing Account':<26} {'Project':<30} {'Curr':<4} {'Net Cost':>12} {'Est. THB':>13} {'Share':>7}")
    print("-" * 98)
    for x in enriched:
        share = (x["est_thb"] / total_thb * 100) if total_thb else 0
        print(
            f"{x['billing_account_name'][:25]:<26} "
            f"{x['project_name'][:29]:<30} "
            f"{x['currency']:<4} "
            f"{x['net_cost']:>12,.2f} "
            f"{x['est_thb']:>13,.2f} "
            f"{share:>6.1f}%"
        )
    print("-" * 98)
    print(f"{'TOTAL (Est. THB @ ' + str(fx_rate) + ')':<75} {total_thb:>13,.2f} {'100.0%':>7}\n")
    return enriched


def export_excel(enriched: list[dict], invoice_month: str, fx_rate: float):
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment

    out_path = f"GCP_Billing_Monitor_{invoice_month}.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = f"Billing {invoice_month}"

    headers = [
        "Billing Account", "Billing Account ID", "Project Name", "Project ID",
        "Currency", "Gross Cost", "Credits", "Net Cost", f"Est. THB (FX {fx_rate})", "% Share"
    ]
    ws.append(headers)
    header_fill = PatternFill("solid", fgColor="1F4E78")
    header_font = Font(bold=True, color="FFFFFF")
    for col in range(1, len(headers) + 1):
        c = ws.cell(1, col)
        c.fill = header_fill
        c.font = header_font
        c.alignment = Alignment(horizontal="center")

    start_row = 2
    end_row = start_row + len(enriched) - 1
    total_row = end_row + 1

    for idx, x in enumerate(enriched):
        r = start_row + idx
        ws.append([
            x["billing_account_name"], x["billing_account_id"],
            x["project_name"], x["project_id"], x["currency"],
            x["gross_cost"], x["credits"], x["net_cost"],
            f'=IF(E{r}="USD", ROUND(H{r}*{fx_rate}, 2), H{r})',
            f"=I{r}/$I${total_row}",
        ])
        for col in (6, 7, 8, 9):
            ws.cell(r, col).number_format = "#,##0.00"
        ws.cell(r, 10).number_format = "0.0%"

    ws.cell(total_row, 1, "TOTAL").font = Font(bold=True)
    ws.cell(total_row, 9, f"=SUM(I{start_row}:I{end_row})").number_format = "#,##0.00"
    ws.cell(total_row, 9).font = Font(bold=True)
    ws.cell(total_row, 10, f"=SUM(J{start_row}:J{end_row})").number_format = "0.0%"
    ws.cell(total_row, 10).font = Font(bold=True)
    ws.freeze_panes = "A2"

    wb.save(out_path)
    print(f"Exported Excel report: {out_path}")


def main():
    parser = argparse.ArgumentParser(description="Monitor GCP Billing across all 12 Billing Accounts via BigQuery Export")
    parser.add_argument("month", nargs="?", default=datetime.date.today().strftime("%Y%m"), help="Invoice month YYYYMM (default: current month)")
    parser.add_argument("--fx", type=float, default=DEFAULT_FX_USD_TO_THB, help=f"USD to THB FX rate (default: {DEFAULT_FX_USD_TO_THB})")
    parser.add_argument("--excel", action="store_true", help="Export summary to an Excel (.xlsx) file")
    args = parser.parse_args()

    rows, ready_names, pending_names = query_billing(args.month)
    enriched = print_table(rows, args.month, args.fx, ready_names, pending_names)
    if args.excel and enriched:
        export_excel(enriched, args.month, args.fx)


if __name__ == "__main__":
    main()
