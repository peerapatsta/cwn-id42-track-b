# 05 · diff รายรหัส TC ระหว่าง BUG_MODE=0 กับ BUG_MODE=1 — แทร็ก B
| ช่วงเวลา | BUG_MODE=0 2026-12-23T13:51:58.393Z · BUG_MODE=1 2026-12-23T13:53:01.712Z · คืนค่า 2026-12-23T13:53:43.990Z |
|---|---|
| ฐาน URL | http://127.0.0.1:3452 |
## ค่าขอบ R1–R4 · G7 (ยิงครบทุกจุดในชุดเดียว)
| รหัส TC | ไฟล์ | ผลที่ถูกต้อง | BUG_MODE=0 | BUG_MODE=1 | ต่าง |
|---|---|---|---|---|---|
| TC-R1-1 | `p39.png` | WARN | WARN | **WARN** | — |
| TC-R1-2 | `p40.png` | WARN | WARN | **WARN** | — |
| TC-R1-3 | `p41.png` | WARN | WARN | **WARN** | — |
| TC-R1-4 | `p69.png` | WARN | WARN | **WARN** | — |
| TC-R1-5 | `p70.png` | ALERT | ALERT | **WARN** | **ต่าง** |
| TC-R1-6 | `p71.png` | ALERT | ALERT | **ALERT** | — |
| TC-R2-1 | `p34.png` | OK | OK | **OK** | — |
| TC-R2-2 | `p35.png` | WARN | WARN | **WARN** | — |
| TC-R2-3 | `p36.png` | WARN | WARN | **WARN** | — |
| TC-R3-1 | `p10_w59.png` | OK | OK | **OK** | — |
| TC-R3-2 | `p10_w60.png` | OK | OK | **OK** | — |
| TC-R3-3 | `p10_w61.png` | INVALID | INVALID | **INVALID** | — |
| TC-R4-1 | `p10_s99.png` | INVALID | INVALID | **INVALID** | — |
| TC-R4-2 | `p10_s100.png` | OK | OK | **OK** | — |
| TC-R4-3 | `p10_s101.png` | OK | OK | **OK** | — |
| TC-PRI-1 | `p90_w61.png` | INVALID | INVALID | **INVALID** | — |
| TC-PRI-2 | `p90_s99.png` | INVALID | INVALID | **INVALID** | — |
| TC-MOCK-1 | `house.png` | OK | OK | **OK** | — |
## กติกาเพดานและคิว G3–G6
| กติกา | จุดที่ยิง | BUG_MODE=0 | BUG_MODE=1 | ต่าง |
|---|---|---|---|---|
| G3 | ชุดด่วน 6 รายการ | HTTP 400 · 0 แถว | **HTTP 201 · 6 แถว** | **ต่าง** |
| G3 | ชุดด่วน 5 รายการ | HTTP 201 · 5 แถว | HTTP 201 · 5 แถว | — |
| G4 | ปกติ 10 + ด่วน 5 + 5 → 5 ลำดับแรก | true,true,true,true,false | true,true,true,true,false | — |
| G5 | fail2 · poison | ERROR/3 · OK/3 | ERROR/3 · OK/3 | — |
| G6 | รายการที่ 200 | HTTP 201 · 200 แถว | HTTP 201 · 200 แถว | — |
| G6 | รายการที่ 201 | HTTP 429 · Retry-After 60 · 200 แถว | **HTTP 201 · Retry-After - · 201 แถว** | **ต่าง** |
| G6 | ชุด 9 รายการขณะคิวเต็ม | HTTP 429 · Retry-After 120 | HTTP 429 · Retry-After 120 | — |
## สรุป: พบกติกาที่ให้ผลต่าง **3 กติกา** → R1 · G3 · G6
- **TC-R1-5** `p70.png` คาด `ALERT` · BUG_MODE=0 ได้ `ALERT` · BUG_MODE=1 ได้ `WARN`
- **G3** ชุดด่วน 6 รายการ: BUG_MODE=0 ปฏิเสธ (HTTP 400) · BUG_MODE=1 รับ (HTTP 201 · 6 แถว)
- **G6** รายการที่ 201: BUG_MODE=0 ได้ 429 + Retry-After 60 · BUG_MODE=1 รับ (HTTP 201 · 201 แถว)
## กติกาที่ยิงแล้วไม่พบความต่าง
- TC-R1-1 `p39.png` → `WARN` เหมือนกันทั้งสองโหมด
- TC-R1-2 `p40.png` → `WARN` เหมือนกันทั้งสองโหมด
- TC-R1-3 `p41.png` → `WARN` เหมือนกันทั้งสองโหมด
- TC-R1-4 `p69.png` → `WARN` เหมือนกันทั้งสองโหมด
- TC-R1-6 `p71.png` → `ALERT` เหมือนกันทั้งสองโหมด
- TC-R2-1 `p34.png` → `OK` เหมือนกันทั้งสองโหมด
- TC-R2-2 `p35.png` → `WARN` เหมือนกันทั้งสองโหมด
- TC-R2-3 `p36.png` → `WARN` เหมือนกันทั้งสองโหมด
- TC-R3-1 `p10_w59.png` → `OK` เหมือนกันทั้งสองโหมด
- TC-R3-2 `p10_w60.png` → `OK` เหมือนกันทั้งสองโหมด
- TC-R3-3 `p10_w61.png` → `INVALID` เหมือนกันทั้งสองโหมด
- TC-R4-1 `p10_s99.png` → `INVALID` เหมือนกันทั้งสองโหมด
- TC-R4-2 `p10_s100.png` → `OK` เหมือนกันทั้งสองโหมด
- TC-R4-3 `p10_s101.png` → `OK` เหมือนกันทั้งสองโหมด
- TC-PRI-1 `p90_w61.png` → `INVALID` เหมือนกันทั้งสองโหมด
- TC-PRI-2 `p90_s99.png` → `INVALID` เหมือนกันทั้งสองโหมด
- TC-MOCK-1 `house.png` → `OK` เหมือนกันทั้งสองโหมด
- G4 ลำดับ 4 : 1 เหมือนกันทั้งสองโหมด
- G5 ลองซ้ำ 3 ครั้ง เหมือนกันทั้งสองโหมด