# REVIEW · B13b (รอบจบ) · APP-SPEC ข้อ 11 (DoD 14 ข้อ)

ตรวจวันที่ 2026-12-23 หลัง B14b แก้ `/api/test/reset` + dispatcher + override แล้ว
**รันจริงในรอบนี้:** `cd tests && PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.ms-playwright npx playwright test --reporter=list` → `15 passed (51.0s)` (DoD1–DoD14 + DoD4b, เคสละ 1 ✓; ต่อไปเรียก "รันซ้ำ")
`python3 verify.py` → `บล็อกที่ผ่านประตูรับ : 13/13` · `บล็อกที่ยังไม่ผ่าน : -` (รันแยก ไม่รันพร้อม Playwright)

หมายเหตุสำคัญ: เทสบางเคสหลวมกว่าสเปก (ระบุในข้อ 10 และ 14) จึงไม่ถือว่า "เทสผ่าน = ข้อ DoD ผ่าน" เสมอไป

## ผลตรวจ

1. **ผ่านบางส่วน — health ผ่าน; clone ใหม่ + จับเวลา 600 วินาที ไม่ได้ตรวจ**
   หลักฐาน: รันซ้ำ DoD1 ✓ (`tests/dod.spec.ts:100`); handler `web/app/api/health/route.ts`. แอปที่รันอยู่ build จาก `docker compose` ในโฟลเดอร์นี้ แต่ไม่ได้ clone ใหม่และไม่ได้จับเวลา build จากศูนย์ (จะ down/ล้างสแตกที่ทีมใช้อยู่) → ส่วนนี้ **ไม่ได้ตรวจ**. ต้องทำ: clone ใหม่ แล้ว `time docker compose up -d --build` + poll `/api/health` ให้ ≤ 600 วิ.
2. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD2 ✓ (`dod.spec.ts:107`) ล็อกอิน staff1/staff2/reviewer1/admin1 สำเร็จ และรหัสผิดเห็น `login-error` (แก้ encodeURIComponent ใน `web/app/login/page.tsx` โดย B14b).
3. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD3 ✓ (`dod.spec.ts:117`) ตารางขอบ R1–R4 ได้สถานะตรงทุกแถวผ่านเว็บจริง; กติกาที่ `web/lib/rules.ts`.
4. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD4 ✓ (30 รายการครบใน 60 วิ, 31 และ 0 ปฏิเสธ; `dod.spec.ts:137`) และ DoD4b ✓ (5 MB พอดีรับ, +1 ไบต์ปฏิเสธ; `:151`). หน้า `web/app/submit/page.tsx` มีแล้ว; validation `web/app/api/batches/route.ts`.
5. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD5 ✓ (`dod.spec.ts:166`) ด่วน 5 รับ / 6 ปฏิเสธทั้งชุด / `data-urgent` ถูก.
6. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD6 ✓ (`dod.spec.ts:181`) หยุด dispatcher ผ่าน `POST /api/test/dispatcher` (`web/app/api/test/dispatcher/route.ts`), ส่งปกติ 10 + ด่วน 10, เปิด, ด่วนติดกันไม่เกิน 4 ขณะมีปกติรอ; ตรรกะ streak `web/lib/dispatcher.ts:71-75`. dispatcher เริ่มได้เพราะ `web/instrumentation.ts:4-5`.
7. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD7 ✓ (`dod.spec.ts:202`) fail2 → attempts=3 สำเร็จ, poison → ERROR attempts=3; `MAX_ATTEMPTS = 3` ที่ `web/lib/dispatcher.ts:6`.
8. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD8 ✓ (`dod.spec.ts:213`) ค้าง 200 รับ, 201 → 429 + `Retry-After: 60`, ชุดด่วนยังรับ; โค้ด `web/app/api/batches/route.ts:15,109`.
9. **ผ่าน**
   หลักฐาน: รันซ้ำ DoD9 ✓ (`dod.spec.ts:226`) reviewer ได้ / staff ไม่ได้ / เหตุผล 9 ปฏิเสธ 10 รับ / `data-original-status` คงอยู่; route `web/app/api/items/override/route.ts:35-36` (403 สำหรับไม่ใช่ reviewer).
10. **ไม่ผ่านตามตัวอักษรของสเปก — ตัวเลขและ CSV ผ่าน แต่ค่า `data-alert` ผิดรูปแบบ**
    หลักฐาน: รันซ้ำ DoD10 ✓ (`dod.spec.ts:267`) อัตรา U1=60.0 (ไม่แดง), U2=50.0 (แดง), CSV หัวคอลัมน์และตัวเลขตรง `report-row`. แต่ `web/app/report/page.tsx:69` ส่ง `data-alert={red ? "true" : "false"}` ขณะที่ APP-SPEC G10 (บรรทัด 91) กำหนด `data-alert="red"`. เทสยอมทั้ง `"red"` และ `"true"` (`dod.spec.ts:~287-288`) จึงผ่านทั้งที่ผิดสเปก; ผู้สอนที่เช็ก `="red"` จะตก. ต้องแก้: เปลี่ยนเป็น `red ? "red" : "ok"` (หรือค่าอื่นที่ไม่ใช่ red) ใน `web/app/report/page.tsx:69` แล้ว build ใหม่ (ไม่อยู่ในขอบเขต B13b ที่เขียนได้เฉพาะ REVIEW.md → ส่งต่อเจ้าของหน้า report).
11. **ผ่าน**
    หลักฐาน: รันซ้ำ DoD11 ✓ (`dod.spec.ts:305`) staff2 ไม่เห็นของ U1, staff1 เปิด `/telemetry` ไม่ได้ (redirect/403), admin1 ส่งงาน/แก้ผลไม่ได้; โค้ด `web/app/telemetry/page.tsx:28`, `web/app/api/batches/route.ts:68`.
12. **ผ่าน**
    หลักฐาน: รันซ้ำ DoD12 ✓ (`dod.spec.ts:329`) `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่. `logs/nginx_access.log` (1000 บรรทัด) นับ `upstream_addr`: `172.20.0.3:8080` 544, `172.20.0.4:8080` 449, คู่ (retry) 7 → มี 2 ที่อยู่.
13. **ผ่าน**
    หลักฐาน: รันซ้ำ DoD13 ✓ (24.3s; `dod.spec.ts:341`) หยุด mock-ai-1 จริง → รอ 10 วิ → ส่ง 20 → ไม่มี ERROR ครบ 20 (เทสสั่ง docker compose stop/start จริง).
14. **ไม่ผ่าน — ไม่มีโค้ดอ่าน `BUG_MODE`**
    หลักฐาน: `grep -rn BUG_MODE` ทั้งโฟลเดอร์ (ไม่รวม node_modules/.next/logs) พบเฉพาะ `docker-compose.yml:12` (ส่ง env), `.env.example:4`, `docs/BUGS-SECRET.md`, เอกสาร/เทส — **ไม่มีไฟล์ใน `web/` อ่านค่านี้** และ `web/lib/rules.ts` ไม่มี `process.env`. DoD14 ที่ผ่าน (`dod.spec.ts:355`) ทดสอบเฉพาะ `BUG_MODE=0` จึงไม่พิสูจน์ข้อนี้. ต้องแก้: ใน `web/lib/rules.ts` ถ้า `process.env.BUG_MODE === "1"` ให้ทำ 3 ข้อตาม `docs/BUGS-SECRET.md` (R1 ขอบ p_pct 40→41, R3 `>`→`>=` สีขาว 60%, R4 `S<100`→`S<=100`) แล้ว build ใหม่และรันด้วย `BUG_MODE=1` ให้เห็นผลผิดทั้ง 3 จุด. (ไม่อยู่ในขอบเขต B13b)

## สรุป

| ผ่าน | ไม่ผ่าน | ไม่ได้ตรวจ/บางส่วน |
|---|---|---|
| 2,3,4,5,6,7,8,9,11,12,13 (11 ข้อ) | 10 (data-alert), 14 (BUG_MODE) | 1 (clone ใหม่ + 600 วิ) |

## เกณฑ์ตรวจของ B13b

- REVIEW มีครบ 14 ข้อ พร้อมหลักฐานที่ตรวจซ้ำได้: **ผ่าน**
- `python3 verify.py` แสดง `บล็อกที่ยังไม่ผ่าน : -`: **ผ่าน** (ดู verify รอบสุดท้ายด้านล่าง)
- DoD แอปครบ 14 ข้อโดยไม่มีข้อค้าง: **ยังไม่ครบ** — ข้อ 10, 14 ไม่ผ่าน และข้อ 1 ยังไม่ได้ตรวจเต็ม
