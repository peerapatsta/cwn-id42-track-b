# cwn-id42-track-b — แทร็ก B · ข้อ 6 StormEye

| | |
|---|---|
| ผู้สอบ | พีระภัทร์ เศรษฐพรนรา · เลขผู้สอบ **42** |
| รหัสพนักงาน | **33665** |
| nonce | `pnb19okkrlt4` |
| ป้ายเครื่อง | `hw-42b-pnb19o` |
| SEED | `1623605759` |
| instance ที่เช่าจริง | `67456300` · RTX 3090 ×2 · ค่าเช่า **$1.594** |

## เปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
curl http://127.0.0.1:3430/api/health     # -> 200 {"status":"ok"}
```

บัญชีทดสอบ: `staff1` `staff2` `reviewer1` `admin1` — รหัสผ่าน `Hw-test-pass`

## ผลที่วัดได้จริง

| หัวข้อ | ผล |
|---|---|
| ชุดวัดผลลับ | **200/200** รายการ |
| failover | 73 คำขอ · ล้มเหลว **0** · success_rate 1.0 |
| heartbeat | 827 บรรทัด (branch `evidence-live`) |
| SLO ที่กำหนด | p95 ttft_ms <= 2000 ms และ p5 speed_tps >= 15.0 |

### loadgen

| users | n | error | p95 | ผล |
|---|---|---|---|---|
| 1 | 46 | 0.0% | ttft 1551.9 ms | ผ่าน |
| 2 | 92 | 0.0% | ttft 1576.5 ms | ผ่าน |
| 4 | 86 | 0.0% | ttft 3571.0 ms | **ไม่ผ่าน** |
| 8 | 66 | 0.0% | ttft 9124.7 ms | **ไม่ผ่าน** |

## หลักฐาน

| ไฟล์ | ที่อยู่ |
|---|---|
| heartbeat (hash chain) | `evidence/live/heartbeat.jsonl` |
| วิดีโอย้อนตรวจ | `evidence/vast_backcheck.mp4` |
| บิลค่าเช่า | `evidence/vast_billing.csv` |
| ผลวัดดิบ | `results/predictions.jsonl` · `results/loadgen_raw.jsonl` · `results/failover.json` |

อ่าน `DELIVERY.md` สำหรับข้อจำกัดและสิ่งที่ยังไม่ผ่าน
