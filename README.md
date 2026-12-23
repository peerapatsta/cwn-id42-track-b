แบบทดสอบจบการศึกษา Teaching CWN

ชื่อ-นามสกุล: พีระภัทร์ เศรษฐพรนรา
รหัสพนักงาน: 33665
เลขผู้สอบ: 42
repository นี้: แทร็ก B ข้อ 6 StormEye

แทร็ก A: ข้อ 10 CoolerCheck
github.com/peerapatsta/cwn-id42-track-a

แทร็ก B: ข้อ 6 StormEye
github.com/peerapatsta/cwn-id42-track-b

---

# cwn-id42-track-b — แทร็ก B ข้อ 6 StormEye

| | |
|---|---|
| ผู้สอบ | พีระภัทร์ เศรษฐพรนรา · เลขผู้สอบ **42** · รหัสพนักงาน **33665** |
| nonce | `pnb19okkrlt4` |
| ป้ายเครื่อง / `STUDENT_TAG` | `hw-42b-pnb19o` |
| `SEED` | `1623605759` (= `int(sha256(nonce)[:8],16)`) |
| ตัวชี้วัดหลัก · เป้า | `f1_damaged` ≥ **0.82** · ชนะ baseline ≥ **0.05** |
| SLO ของการเสิร์ฟ | p95 ttft_ms <= 2000 ms · p5 speed_tps >= 15.0 · error < 1% |
| asset ของ Release `hw-final` | `adapter.tar.gz` |

## เปิดระบบโหมดจำลอง (3 คำสั่ง)

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
curl http://127.0.0.1:3430/api/health     # -> 200 {"status":"ok"}
```

บัญชีทดสอบ (รหัสผ่าน `Hw-test-pass`): `staff1`(U1) · `staff2`(U2) · `reviewer1` · `admin1`

## แผนที่เอกสาร

| หมวด | ที่อยู่ |
|---|---|
| Requirement · Design | `hw/docs/` — `USER-STORIES.md` · `REQUIREMENTS.md` · `DESIGN.md` · `TEST-DATA.md` · `BUGS-SECRET.md` |
| Planning · Build | `hw/plan/` — `blocks.json` · `PLAN.md` · `REPORT.md` · `dag.png` · `gantt-plan.png` · `gantt-actual.png` · `hw/agent-team/` |
| Verification | `hw/test/` — `CHARTERS.md` · `EXPLORATION.md` · `TEST-PLAN.md` · `PLAN-REVIEW.md` · `TEST-REPORT.md` · `BUG-HUNT.md` |
| ผลจาก GPU | `hw/results/` — `train/` · `quality/` · `serving/` · `cost.md` · `deploy/E2E.md` |
| หลักฐานสด | branch `evidence-live` · `evidence/` |
| ข้อจำกัดและสิ่งที่ไม่ผ่าน | `DELIVERY.md` ← **อ่านก่อนให้คะแนน** |

> งานนี้รัน GPU **2 รอบ** · รอบที่ 1 (23 ธ.ค. 04:29–08:04 UTC) และรอบที่ 2 (23 ธ.ค. 11:12 UTC เป็นต้นไป) ที่แก้ข้อผิดพลาดของรอบแรก
> `evidence/live/heartbeat.jsonl` คือโซ่ของ **รอบที่ 2** · โซ่ของรอบที่ 1 เก็บครบทุกไบต์ที่ `evidence/live/heartbeat-run1.jsonl` และ branch `evidence-live-run1`
> รายละเอียดว่าอะไรเปลี่ยนและทำไม อยู่ใน `DELIVERY.md`
