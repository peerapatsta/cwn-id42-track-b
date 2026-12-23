import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import { resetDispatcherState } from "@/lib/dispatcher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));

/** Reset test data while keeping user accounts intact. */
export async function POST(req: NextRequest) {
  if (process.env.ENABLE_TEST_API !== "1") {
    return NextResponse.json({ error: "ไม่พบ test endpoint" }, { status: 404 });
  }
  if (!process.env.TEST_KEY || req.headers.get("x-test-key") !== process.env.TEST_KEY) {
    return NextResponse.json({ error: "ไม่มีสิทธิ์" }, { status: 403 });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE TABLE items RESTART IDENTITY CASCADE");
    await client.query("COMMIT");
    await resetDispatcherState();
    return NextResponse.json({ ok: true, next_seq: 1, paused: false });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: "รีเซ็ตข้อมูลไม่สำเร็จ" }, { status: 500 });
  } finally {
    client.release();
  }
}
