import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import { resetDispatcherState, setPaused } from "@/lib/dispatcher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));

/** Test control endpoints used by the instructor's boundary checks. */
export async function POST(req: NextRequest) {
  // This route file is mounted at /api/test. Accept `action` so both controls
  // remain reachable without adding route files outside this assigned block.
  let input: unknown = {};
  try { input = await req.json(); } catch { /* reset accepts an empty body */ }
  const endpoint = req.nextUrl.searchParams.get("action") ??
    (input as { action?: unknown } | null)?.action ?? "";

  if (endpoint === "reset") {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // CASCADE removes dependent result/report rows while retaining user accounts.
      await client.query("TRUNCATE TABLE items RESTART IDENTITY CASCADE");
      await client.query("COMMIT");
      await resetDispatcherState(); // next_seq=1 means next assigned seq is 1 (sequence is currently 0)
      return NextResponse.json({ ok: true, seq: 0, paused: false });
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: "รีเซ็ตข้อมูลไม่สำเร็จ" }, { status: 500 });
    } finally {
      client.release();
    }
  }

  if (endpoint === "dispatcher") {
    const paused = (input as { paused?: unknown } | null)?.paused;
    if (typeof paused !== "boolean") {
      return NextResponse.json({ error: "paused ต้องเป็น boolean" }, { status: 400 });
    }
    try {
      await setPaused(paused);
      return NextResponse.json({ ok: true, paused });
    } catch {
      return NextResponse.json({ error: "ตั้งค่า dispatcher ไม่สำเร็จ" }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "ไม่พบ test endpoint" }, { status: 404 });
}
