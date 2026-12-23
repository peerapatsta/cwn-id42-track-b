import { createHmac, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
import { redirect } from "next/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));

type User = { id: number; username: string; role: string; unit: string | null };
type Item = {
  id: number; batch_id: string; unit: string; urgent: boolean; status: string; original_status: string | null;
  seq: number | null; attempts: number; upstream: string | null; request_id: string | null;
  filename: string; created_at: Date;
};

async function currentUser(cookie: string | undefined): Promise<User | null> {
  if (!cookie) return null;
  const i = cookie.lastIndexOf(".");
  if (i < 1) return null;
  let username: string;
  try { username = decodeURIComponent(cookie.slice(0, i)); } catch { return null; }
  const expected = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret").update(username).digest("hex");
  const received = cookie.slice(i + 1);
  if (received.length !== expected.length || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return null;
  const result = await pool.query("SELECT id, username, role, unit FROM users WHERE username = $1", [username]);
  return result.rows[0] ?? null;
}

function stamp() {
  const commit = process.env.COMMIT_SHA || process.env.GIT_COMMIT || "unknown";
  return `${process.env.STUDENT_TAG || ""} · ${process.env.AI_MODE || "mock"} · ${commit.slice(0, 7)} · ${new Date().toISOString()}${process.env.AI_MODE === "gpu" && process.env.VAST_INSTANCE_ID ? ` · ${process.env.VAST_INSTANCE_ID}` : ""}`;
}

export default async function ResultsPage({ searchParams }: { searchParams?: Promise<{ error?: string }> }) {
  const { cookies } = await import("next/headers");
  const user = await currentUser((await cookies()).get("session")?.value);
  if (!user) redirect("/login");
  const isReviewer = user.role === "reviewer";
  const isAdmin = user.role === "admin";
  const result = isReviewer || isAdmin
    ? await pool.query<Item>("SELECT id::int, batch_id, unit, urgent, status, original_status, seq::int, attempts, upstream, request_id, filename, created_at FROM items ORDER BY created_at DESC, id DESC")
    : await pool.query<Item>("SELECT id::int, batch_id, unit, urgent, status, original_status, seq::int, attempts, upstream, request_id, filename, created_at FROM items WHERE unit = $1 ORDER BY created_at DESC, id DESC", [user.unit]);
  const params = await searchParams;
  return <main>
    <h1>ผลการตรวจ</h1>
    {params?.error && <p role="alert" data-testid="override-error">{params.error}</p>}
    <p>เข้าสู่ระบบในชื่อ {user.username}</p>
    <section aria-label="ผลการส่งงาน">
      {result.rows.map((item) => <article key={item.id} data-testid="result-row"
        data-item={item.id} data-batch={item.batch_id} data-unit={item.unit} data-urgent={String(item.urgent)} data-status={item.status}
        data-original-status={item.original_status ?? ""} data-seq={item.seq ?? ""} data-attempts={item.attempts}
        data-upstream={item.upstream ?? ""} data-request-id={item.request_id ?? ""}>
        <h2>#{item.id} · {item.filename}</h2>
        <p>หน่วย {item.unit} · {item.urgent ? "ด่วน" : "ปกติ"} · สถานะ {item.status}
          {item.original_status && ` (ผลเดิม ${item.original_status})`}</p>
        <p>ลำดับ {item.seq ?? "รอจัดคิว"} · ลอง {item.attempts} ครั้ง · upstream {item.upstream ?? "—"}
          {item.request_id && ` · request ${item.request_id}`}</p>
        <p><a data-testid="batch-open" href={`/batch/${item.batch_id}`}>ดูรายละเอียดชุดงาน</a></p>
        {isReviewer && <details>
          <summary><span data-testid="override-open">แก้ผล</span></summary>
          <form action="/api/items/override" method="post">
            <input type="hidden" name="item_id" value={item.id} />
            <label>สถานะใหม่ <select name="status" data-testid="override-status" required defaultValue="">
              <option value="" disabled>เลือกสถานะ</option>
              {["OK", "WARN", "ALERT", "INVALID"].map((status) => <option key={status}>{status}</option>)}
            </select></label>
            <label>เหตุผล <textarea name="reason" data-testid="override-reason" minLength={10} required /></label>
            <button type="submit" data-testid="override-submit">บันทึกผล</button>
          </form>
        </details>}
      </article>)}
      {result.rows.length === 0 && <p>ยังไม่มีรายการ</p>}
    </section>
    <footer data-testid="build-stamp">{stamp()}</footer>
  </main>;
}
