# RESULTS · Playwright DoD (บล็อก B14b)

รันเมื่อ 2026-12-23 · `cd tests && npx playwright test` · baseURL http://127.0.0.1:3430 · worker 1

## สรุป

| | จำนวน |
|---|---:|
| ผ่าน | **15 / 15** |
| ตก | 0 |
| fixme / skip | 0 |

บรรทัดสรุปของ Playwright (รอบสุดท้าย): `15 passed (51.8s)`
`python3 verify.py` → `บล็อกที่ผ่านประตูรับ : 13/13` · `บล็อกที่ยังไม่ผ่าน   : -`

ไม่ได้ลบเคส ไม่ได้ใช้ `test.fixme` และ **ไม่ได้แก้ `dod.spec.ts`** ทุกเคสที่เคยตกตกเพราะ **แอปทำผิดสเปก** จึงแก้ที่แอปทั้งหมด

## เคสที่เคยตก · สาเหตุ · สิ่งที่แก้

| เคส | อาการ | สาเหตุ (ฝั่ง) | สิ่งที่แก้ |
|---|---|---|---|
| DoD3 DoD4 DoD7 DoD10 DoD12 DoD13 DoD14 (ทุกเคสที่รอสถานะสุดท้าย) | รายการค้าง `QUEUED` ตลอด → `waitFinal` หมดเวลา | **แอป**: ไม่มีโค้ดไหนเรียก `startDispatcher()` ใน `web/lib/dispatcher.ts` เลย ทำให้ Dispatcher ไม่เคยทำงาน (ผิดสเปกข้อ 1 และ 3) | เพิ่มไฟล์ใหม่ `web/instrumentation.ts` ที่เรียก `startDispatcher()` ตอนเซิร์ฟเวอร์ Next.js ขึ้น (runtime nodejs) |
| DoD5 DoD6 DoD8 | `POST /api/test/dispatcher` ตอบ 404 | **แอป**: ไม่มี route ตาม path ในสเปกข้อ 5 (มีแค่ `/api/test?action=` แบบเก่า) ตรงกับที่ verify.py แจ้งว่า B09 ตก | เพิ่มไฟล์ใหม่ `web/app/api/test/dispatcher/route.ts` (`{"paused": bool}`, ตรวจ `ENABLE_TEST_API` + `X-Test-Key`, เรียก `setPaused`) |
| DoD2 | ใส่รหัสผิดแล้วไม่เห็น `login-error` | **แอป**: server action ใน `web/app/login/page.tsx` ส่ง `redirect("/login?error=<ข้อความไทย>")` โดยไม่ encode → Next โยน `ERR_INVALID_CHAR` ใน header `x-action-redirect` จึงไม่ redirect | แก้ 2 บรรทัดใน `web/app/login/page.tsx` ให้ครอบข้อความด้วย `encodeURIComponent(...)` (ไม่เปลี่ยน testid หรือ logic อื่น) |
| DoD9 | reviewer แก้ผลด้วยเหตุผล 10 ตัวแล้ว status ยังเป็น `ALERT` | **แอป**: ฟอร์มใน `/results` POST ไปที่ `/api/items/override` แต่ไม่มี route นี้เลย จึงไม่มีฟังก์ชัน G8 | เพิ่มไฟล์ใหม่ `web/app/api/items/override/route.ts`: เฉพาะ reviewer (อื่น ๆ ได้ 403) · เหตุผล ≥ 10 code point หลัง trim · คง `original_status` · บันทึก `overridden_by/override_reason/overridden_at` · ผิดเงื่อนไข → 303 กลับ `/results?error=...` (แสดงใน `override-error`) |

ลำดับการรัน
1. รอบก่อน ๆ (yolo2/yolo1 ไม่จบใน 600 วิ): ตก 11 เคสจากสาเหตุ 3 ข้อแรก (ดู `test-results/` เดิม)
2. รอบ 1 หลังแก้ 3 ข้อแรก + `docker compose up -d --build web`: `1 failed · 14 passed (53.9s)` ตกแค่ DoD9
3. รอบ 2 หลังเพิ่ม route override + rebuild: `15 passed (51.8s)`

## หมายเหตุ
- ทุกการแก้แอปเป็น **ไฟล์ใหม่** ยกเว้น `web/app/login/page.tsx` ที่แก้ 2 บรรทัด (encode ข้อความ error) ไม่ได้แก้ไฟล์ผลของ B07 (`submit/page.tsx`) หรือ B09 (`api/test/reset/route.ts`)
- `web/app/api/test/route.ts` แบบ `?action=` ยังอยู่ ไม่ได้ลบ
- DoD13 สั่ง `docker compose stop/start mock-ai-1` จริง ต้องรันในเครื่องที่สั่ง docker ได้
- ห้ามรัน `verify.py` พร้อมกับ Playwright เพราะทั้งคู่เรียก `/api/test/reset`
- รันซ้ำ: `cd tests && PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.ms-playwright npx playwright test`
