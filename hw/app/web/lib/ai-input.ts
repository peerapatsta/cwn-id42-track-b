// hook `loadInput` ของ Dispatcher — อ่านไฟล์ภาพที่ /api/batches เขียนไว้ แล้วคำนวณ S/W/P เอง
//
// ที่เก็บไฟล์กำหนดโดย web/app/api/batches/route.ts = `${UPLOAD_DIR}/<batch_id>/<item_id>`
// (ค่าเริ่มต้น UPLOAD_DIR = /data/uploads · Dispatcher ทำงานใน process เดียวกับ API จึงอ่านได้)
//
// แทร็ก B ต้องมี imageStats เสมอ ไม่งั้น rules.computeStatus จะโยน "track B requires image stats"
// แล้วรายการจะลองซ้ำ 3 ครั้งจนกลายเป็น ERROR ทั้งหมด (ต้นเหตุของบั๊กเดิมคือไม่มีใครเรียก
// configureDispatcher เลย hooks.loadInput จึงเป็น undefined)

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AiInput, PickedItem } from "./dispatcher";
import { imageStats } from "./image-stats";
import { trackFromTag } from "./rules";

export const UPLOAD_DIR = process.env.UPLOAD_DIR || "/data/uploads";

export function uploadPath(batchId: string, itemId: number | string): string {
  return path.join(UPLOAD_DIR, batchId, String(itemId));
}

export async function loadInput(item: PickedItem): Promise<AiInput | undefined> {
  // แทร็ก A ใช้แค่ metadata (จำนวนกรอบมาจากโมเดล) จึงไม่ต้องเปิดไฟล์ภาพ
  if (trackFromTag(process.env.STUDENT_TAG) !== "B") return undefined;
  const buf = await readFile(uploadPath(item.batch_id, item.id));
  return { imageStats: imageStats(buf) };
}
