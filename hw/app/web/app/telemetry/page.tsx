import { createHmac, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import BuildStamp from "../_components/BuildStamp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));
const UPSTREAMS = ["mock-ai-0", "mock-ai-1"] as const;
// Contract shared with /report CSV: date,unit,total,ok,warn,alert,invalid,error,ok_rate

export default async function TelemetryPage() {
  const cookieStore = await cookies();
  const raw = cookieStore.get("session")?.value;
  if (!raw) redirect("/login");
  const dot = raw.lastIndexOf(".");
  const username = dot > 0 ? decodeURIComponent(raw.slice(0, dot)) : "";
  const signature = raw.slice(dot + 1);
  const expected = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret")
    .update(username).digest("hex");
  if (!username || signature.length !== expected.length ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) redirect("/login");

  const userResult = await pool.query<{ role: string }>("SELECT role FROM users WHERE username = $1", [username]);
  if (userResult.rows[0]?.role !== "admin") redirect("/login");

  const [pendingResult, upstreamResult] = await Promise.all([
    pool.query<{ pending: number }>(
      // telemetry-pending = "จำนวนรายการปกติที่ QUEUED + PROCESSING" (ไม่นับชุดด่วน · ตรงกับ P ของ G6)
      "SELECT count(*)::int AS pending FROM items WHERE urgent = FALSE AND status IN ('QUEUED', 'PROCESSING')",
    ),
    pool.query<{ upstream: string; count: number; last_at: Date | null; last_status: string | null }>(
      `SELECT upstream, count(*)::int AS count,
              (array_agg(status ORDER BY COALESCE(done_at, picked_at, created_at) DESC, id DESC))[1] AS last_status,
              max(COALESCE(done_at, picked_at, created_at)) AS last_at
         FROM items WHERE upstream = ANY($1::text[]) GROUP BY upstream`,
      [UPSTREAMS],
    ),
  ]);

  const upstreams = new Map(upstreamResult.rows.map((row) => [row.upstream, row]));
  const latestResponse = Math.max(...upstreamResult.rows.map((row) => row.last_at?.getTime() ?? 0));
  const now = Date.now();

  return <main>
    <h1>สถานะระบบ</h1>
    <p data-testid="telemetry-pending">งานค้าง: {pendingResult.rows[0]?.pending ?? 0}</p>
    <table>
      <thead><tr><th>Upstream</th><th>สถานะ</th><th>จำนวนรายการ</th></tr></thead>
      <tbody>{UPSTREAMS.map((name) => {
        const row = upstreams.get(name);
        const lastAt = row?.last_at?.getTime() ?? 0;
        const down = row?.last_status === "ERROR" ||
          (latestResponse > 0 && latestResponse - lastAt > 30_000 && now - latestResponse <= 30_000);
        return <tr key={name} data-testid="upstream-row" data-upstream={name}
          data-state={down ? "down" : "up"} data-count={row?.count ?? 0}>
          <td>{name}</td><td>{down ? "down" : "up"}</td><td>{row?.count ?? 0}</td>
        </tr>;
      })}</tbody>
    </table>
    <BuildStamp />
  </main>;
}
