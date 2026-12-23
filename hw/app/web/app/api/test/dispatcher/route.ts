// B14b: POST /api/test/dispatcher {"paused": true|false} ตาม APP-SPEC ข้อ 5
import { NextRequest, NextResponse } from "next/server";
import { setPaused } from "@/lib/dispatcher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (process.env.ENABLE_TEST_API !== "1") {
    return NextResponse.json({ error: "ไม่พบ test endpoint" }, { status: 404 });
  }
  if (!process.env.TEST_KEY || req.headers.get("x-test-key") !== process.env.TEST_KEY) {
    return NextResponse.json({ error: "ไม่มีสิทธิ์" }, { status: 403 });
  }
  const input = await req.json().catch(() => null);
  const paused = (input as { paused?: unknown } | null)?.paused;
  if (typeof paused !== "boolean") {
    return NextResponse.json({ error: "paused ต้องเป็น boolean" }, { status: 400 });
  }
  try {
    await setPaused(paused);
    return NextResponse.json({ ok: true, paused });
  } catch {
    return NextResponse.json({ error: "ตั้งสถานะ dispatcher ไม่สำเร็จ" }, { status: 500 });
  }
}
