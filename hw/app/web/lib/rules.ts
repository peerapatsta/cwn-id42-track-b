// กติกากลาง: R1-R4 (แทร็ก A/B) + G7 + G9 + G10 · ไฟล์เดียวใช้ร่วม mock และ gpu · ไม่พึ่งไลบรารีใด
// เทียบค่าด้วยจำนวนเต็มเท่านั้น (กัน float)

export type Track = "A" | "B";
export type FinalStatus = "OK" | "WARN" | "ALERT" | "INVALID";
export type ItemStatus = FinalStatus | "ERROR" | "QUEUED" | "PROCESSING";

/** G7: ลำดับความรุนแรง INVALID > ALERT > WARN > OK */
const SEVERITY: Record<FinalStatus, number> = { OK: 0, WARN: 1, ALERT: 2, INVALID: 3 };
export function worse(a: FinalStatus, b: FinalStatus): FinalStatus {
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}
/** "อย่างน้อย X" = รุนแรงไม่น้อยกว่า X */
export function atLeast(s: FinalStatus, min: FinalStatus): FinalStatus {
  return worse(s, min);
}

export function trackFromTag(tag: string | undefined): Track {
  return (tag ?? "").startsWith("hw-42b") ? "B" : "A";
}


/** BUG_MODE=1 (APP-SPEC ข้อ 9) — รายละเอียดที่ docs/BUGS-SECRET.md · BUG_MODE=0 ต้องถูกเสมอ */
function bugMode(): boolean {
  return process.env.BUG_MODE === "1";
}

// ---------- แทร็ก A ----------
export interface CoolerAnswer { cola: number; fanta: number; sprite: number }

export function statusA(a: CoolerAnswer): FinalStatus {
  const { cola, fanta, sprite } = a;
  const T = cola + fanta + sprite;
  const N = Math.min(cola, fanta, sprite);
  if (T === 0 || T > 45) return "INVALID"; // R4
  let s: FinalStatus = T >= (bugMode() ? 21 : 20) ? "OK" : T >= 10 ? "WARN" : "ALERT"; // R1
  if (N === 0) s = worse(s, "ALERT"); // R2
  else if (N === 1 || N === 2) s = atLeast(s, "WARN"); // R3
  return s;
}

// ---------- แทร็ก B ----------
export interface StormInput {
  p_pct: number;
  /** ด้านสั้นของภาพ (พิกเซล) */
  shortSide: number;
  /** W = พิกเซลที่ R,G,B ≥ 230 */
  whitePixels: number;
  /** P = พิกเซลทั้งหมด */
  totalPixels: number;
}

export function statusB(i: StormInput): FinalStatus {
  if (i.shortSide < 100) return "INVALID"; // R4
  if (i.whitePixels * 100 > 60 * i.totalPixels) return "INVALID"; // R3
  let s: FinalStatus = i.p_pct >= (bugMode() ? 71 : 70) ? "ALERT" : i.p_pct >= 40 ? "WARN" : "OK"; // R1
  if (i.p_pct >= 35 && i.p_pct <= 65) s = atLeast(s, "WARN"); // R2
  return s;
}

/** ตัวช่วยเรียกรวม: answer ดิบจาก AI + (แทร็ก B) ข้อมูลภาพที่ web อ่านเอง */
export function computeStatus(
  track: Track,
  answer: Record<string, unknown>,
  image?: { shortSide: number; whitePixels: number; totalPixels: number },
): FinalStatus {
  if (track === "A") {
    return statusA({
      cola: Number(answer.cola) || 0,
      fanta: Number(answer.fanta) || 0,
      sprite: Number(answer.sprite) || 0,
    });
  }
  if (!image) throw new Error("track B requires image stats");
  return statusB({ p_pct: Number(answer.p_pct) || 0, ...image });
}

// ---------- G9 / G10 ----------
export interface Counts { ok: number; warn: number; alert: number; invalid?: number; error?: number }

/** อัตราปกติเป็นหน่วย 0.1% (จำนวนเต็ม) ปัดครึ่งขึ้น · ตัวหาร 0 → null (NA) */
export function okRateTenths(c: Counts): number | null {
  const d = c.ok + c.warn + c.alert;
  if (d === 0) return null;
  return Math.floor((c.ok * 2000 + d) / (2 * d)); // floor(ok*1000/d + 1/2)
}

/** สตริง 1 ตำแหน่ง เช่น "80.0" หรือ "NA" */
export function okRateString(c: Counts): string {
  const t = okRateTenths(c);
  return t === null ? "NA" : `${Math.floor(t / 10)}.${t % 10}`;
}

export const RED_THRESHOLD: Record<Track, number> = { A: 60, B: 50 };

/** G10: แดงเมื่อ ต่ำกว่า เกณฑ์ · เท่ากับไม่แดง · NA ไม่แดง */
export function isRed(c: Counts, track: Track): boolean {
  const t = okRateTenths(c);
  return t !== null && t < RED_THRESHOLD[track] * 10;
}

/** G9: วันที่ (YYYY-MM-DD) ตาม Asia/Bangkok (UTC+7 ไม่มี DST) */
export function bangkokDate(d: Date): string {
  return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}
