import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHmac, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
import { isRed, okRateString, trackFromTag, type Counts } from "../../lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));
const csvColumns = ["date", "unit", "total", "ok", "warn", "alert", "invalid", "error", "ok_rate"];
const csvCell = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`;

function bangkokToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function BuildStamp() {
  const now = new Date().toISOString();
  const mode = process.env.AI_MODE || "mock";
  return <footer data-testid="build-stamp">{process.env.STUDENT_TAG || "cwn-final-42"} · {mode} · {(process.env.GIT_COMMIT || process.env.COMMIT_SHA || "unknown").slice(0, 7)} · {now}{mode === "gpu" && process.env.VAST_INSTANCE_ID ? ` · ${process.env.VAST_INSTANCE_ID}` : ""}</footer>;
}

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const c = await cookies();
  const raw = c.get("session")?.value;
  if (!raw) redirect("/login");
  const dot = raw.lastIndexOf(".");
  const username = dot > 0 ? decodeURIComponent(raw.slice(0, dot)) : "";
  const signature = raw.slice(dot + 1);
  const expected = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret").update(username).digest("hex");
  if (!username || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) redirect("/login");
  const userResult = await pool.query("SELECT id, role, unit FROM users WHERE username=$1", [username]);
  const user = userResult.rows[0];
  if (!user) redirect("/login");
  if (user.role === "admin") redirect("/telemetry");
  if (user.role !== "reviewer" && user.role !== "submitter") redirect("/login");

  const params = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date || "") ? params.date! : bangkokToday();
  const values: unknown[] = [date];
  let unitClause = "";
  if (user.role === "submitter") { values.push(user.unit); unitClause = " AND unit=$2"; }
  const result = await pool.query(
    `SELECT unit,
      count(*) FILTER (WHERE status='OK')::int AS ok,
      count(*) FILTER (WHERE status='WARN')::int AS warn,
      count(*) FILTER (WHERE status='ALERT')::int AS alert,
      count(*) FILTER (WHERE status='INVALID')::int AS invalid,
      count(*) FILTER (WHERE status='ERROR')::int AS error
     FROM items WHERE (created_at AT TIME ZONE 'Asia/Bangkok')::date=$1::date${unitClause}
     GROUP BY unit ORDER BY unit`, values);

  const rows = result.rows.map((r) => {
    const counts: Counts = { ok: r.ok, warn: r.warn, alert: r.alert, invalid: r.invalid, error: r.error };
    const total = r.ok + r.warn + r.alert + r.invalid + r.error;
    const rate = okRateString(counts);
    return { unit: r.unit as string, counts, total, rate, red: isRed(counts, trackFromTag(process.env.STUDENT_TAG)) };
  });
  const csv = [csvColumns.join(","), ...rows.map(({ unit, total, counts, rate }) => [date, unit, total, counts.ok, counts.warn, counts.alert, counts.invalid, counts.error, rate].map(csvCell).join(","))].join("\r\n");
  const href = `data:text/csv;charset=utf-8,%EF%BB%BF${encodeURIComponent(csv)}`;

  return <main>
    <h1>รายงานผล</h1>
    <form method="get"><label htmlFor="report-date">วันที่ </label><input id="report-date" data-testid="report-date" name="date" type="date" defaultValue={date} /><button type="submit">แสดง</button></form>
    <a data-testid="report-export-csv" href={href} download={`report-${date}.csv`}>ส่งออก CSV</a>
    <table><thead><tr><th>หน่วย</th><th>OK rate</th><th>Alert</th><th>รวม</th></tr></thead><tbody>
      {rows.map(({ unit, counts, total, rate, red }) => <tr key={unit} data-testid="report-row" data-unit={unit} data-ok-rate={rate} data-alert={red ? "red" : "none"} data-total={total} data-n-ok={counts.ok} data-n-warn={counts.warn} data-n-alert={counts.alert} data-n-invalid={counts.invalid} data-n-error={counts.error}>
        <td>{unit}</td><td>{rate}%</td><td style={{ color: red ? "red" : "inherit" }}>{counts.alert}</td><td>{total}</td>
      </tr>)}
    </tbody></table>
    <BuildStamp />
  </main>;
}
