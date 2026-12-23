// หน้ารายละเอียดชุดงาน — ข้อกำหนดเพิ่มของแทร็ก B (โจทย์ข้อ 6 StormEye · TC-SUM-1)
//   `data-testid="batch-summary"` ต้องแสดง
//     1) จำนวนรายการต่อสถานะของชุดนั้น
//     2) `summary_th` ของ 3 รายการที่ `p_pct` สูงสุด (มาก→น้อย · เท่ากันเรียงตาม data-seq จากน้อยไปมาก)
// สิทธิ์เหมือนหน้า /results: ผู้ส่งงานเห็นเฉพาะหน่วยตัวเอง · ผู้ตรวจทาน/ผู้ดูแลระบบเห็นทุกหน่วย
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Pool } from "pg";
import BuildStamp from "../../_components/BuildStamp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));

const FINAL = ["OK", "WARN", "ALERT", "INVALID", "ERROR"] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = {
  id: number; unit: string; urgent: boolean; status: string; seq: number | null;
  filename: string; answer: Record<string, unknown> | null; raw: unknown;
};

async function currentUser(cookie: string | undefined) {
  if (!cookie) return null;
  const i = cookie.lastIndexOf(".");
  if (i < 1) return null;
  let username: string;
  try { username = decodeURIComponent(cookie.slice(0, i)); } catch { return null; }
  const expected = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret").update(username).digest("hex");
  const received = cookie.slice(i + 1);
  if (received.length !== expected.length || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return null;
  const r = await pool.query<{ id: number; username: string; role: string; unit: string | null }>(
    "SELECT id, username, role, unit FROM users WHERE username = $1", [username]);
  return r.rows[0] ?? null;
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
}

/** p_pct อยู่ใน answer (โหมด mock) · เผื่อ raw ของฝั่ง GPU ไว้ด้วย */
function pPct(row: Row): number | null {
  const a = num(row.answer?.p_pct);
  if (a !== null) return a;
  const raw = row.raw as Record<string, unknown> | null;
  return num(raw?.p_pct);
}

/**
 * summary_th: โหมด mock เก็บไว้ใน raw · ฝั่ง GPU คำตอบดิบอยู่ใน raw.text ซึ่งเป็น JSON 1 ก้อน
 * ({"label": ..., "summary_th": ...}) จึงลองอ่านทั้ง 3 ที่ตามลำดับ
 */
function summaryTh(row: Row): string {
  const fromAnswer = row.answer?.summary_th;
  if (typeof fromAnswer === "string" && fromAnswer) return fromAnswer;
  const raw = row.raw as Record<string, unknown> | null;
  if (typeof raw?.summary_th === "string" && raw.summary_th) return raw.summary_th;
  if (typeof raw?.text === "string") {
    try {
      const parsed = JSON.parse(raw.text) as Record<string, unknown>;
      if (typeof parsed.summary_th === "string") return parsed.summary_th;
    } catch { /* คำตอบดิบไม่ใช่ JSON → ไม่มีสรุป */ }
  }
  return "";
}

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: batchId } = await params;
  const user = await currentUser((await cookies()).get("session")?.value);
  if (!user) redirect("/login");
  if (!UUID_RE.test(batchId)) notFound();

  const result = await pool.query<Row>(
    `SELECT id::int, unit, urgent, status, seq::int, filename, answer, raw
       FROM items WHERE batch_id = $1 ORDER BY seq NULLS LAST, id`, [batchId]);
  const rows = result.rows;
  if (rows.length === 0) notFound();
  // G12: ผู้ส่งงานเห็นได้เฉพาะชุดของหน่วยตัวเอง
  if (user.role === "submitter" && rows.some((r) => r.unit !== user.unit)) redirect("/login");

  const counts = Object.fromEntries(FINAL.map((s) => [s, rows.filter((r) => r.status === s).length])) as
    Record<(typeof FINAL)[number], number>;
  const pending = rows.filter((r) => r.status === "QUEUED" || r.status === "PROCESSING").length;

  // 3 รายการที่ p_pct สูงสุด · เท่ากันเรียงตาม seq จากน้อยไปมาก (ยังไม่ถูกหยิบ = ท้ายสุด)
  const top = rows
    .map((r) => ({ row: r, p: pPct(r), summary: summaryTh(r) }))
    .filter((x) => x.p !== null)
    .sort((a, b) => (b.p! - a.p!) || ((a.row.seq ?? Number.MAX_SAFE_INTEGER) - (b.row.seq ?? Number.MAX_SAFE_INTEGER)))
    .slice(0, 3);

  return <main>
    <h1>รายละเอียดชุดงาน</h1>
    <p>รหัสชุด {batchId} · หน่วย {rows[0].unit} · {rows[0].urgent ? "ด่วน" : "ปกติ"} · {rows.length} รายการ</p>

    <section data-testid="batch-summary" data-batch={batchId} data-total={rows.length}
      data-n-ok={counts.OK} data-n-warn={counts.WARN} data-n-alert={counts.ALERT}
      data-n-invalid={counts.INVALID} data-n-error={counts.ERROR} data-n-pending={pending}>
      <h2>สรุปชุดงาน</h2>
      <ul>
        {FINAL.map((s) => <li key={s} data-testid="batch-status-count" data-status={s} data-count={counts[s]}>
          {s} {counts[s]}
        </li>)}
        <li data-testid="batch-status-count" data-status="PENDING" data-count={pending}>รอประมวลผล {pending}</li>
      </ul>
      <h3>สรุป 3 รายการที่ค่าความเสียหายสูงสุด</h3>
      <ol data-testid="batch-top-summaries">
        {top.map(({ row, p, summary }) => <li key={row.id} data-testid="batch-top-item"
          data-item={row.id} data-seq={row.seq ?? ""} data-p-pct={p ?? ""} data-status={row.status}>
          {summary || "(ไม่มีข้อความสรุป)"}
        </li>)}
      </ol>
      {top.length === 0 && <p>ยังไม่มีรายการที่มีค่า p_pct (แทร็ก A ไม่ใช้ค่านี้)</p>}
    </section>

    <h2>รายการในชุด</h2>
    <table><thead><tr><th>ลำดับ</th><th>ไฟล์</th><th>สถานะ</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id} data-testid="batch-item" data-item={r.id} data-seq={r.seq ?? ""}
        data-status={r.status} data-p-pct={pPct(r) ?? ""}>
        <td>{r.seq ?? "—"}</td><td>{r.filename}</td><td>{r.status}</td>
      </tr>)}
    </tbody></table>

    <p><a href="/results">กลับไปหน้าผลการตรวจ</a></p>
    <BuildStamp />
  </main>;
}
