// APP-SPEC ข้อ 1: GET /api/health → 200 + {"status":"ok"} ภายใน 600 วินาที
// ไม่ผ่านข้อนี้ = หมวด V 22 คะแนนเป็น 0 ทั้งหมวด จึงต้องเรียบง่ายและพึ่งพาอะไรน้อยที่สุด
import { NextResponse } from "next/server";
import { ensureSchema, pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSchema();
    await pool().query("SELECT 1");
    return NextResponse.json({ status: "ok" }, { status: 200 });
  } catch (e) {
    return NextResponse.json(
      { status: "starting", detail: e instanceof Error ? e.message : String(e) },
      { status: 503 },
    );
  }
}
