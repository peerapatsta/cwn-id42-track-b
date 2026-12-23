# E2E · แทร็ก B · 10 รายการผ่านระบบเสิร์ฟจริงบน GPU (รอบที่ 2)

> **วิธีส่ง:** 10 รายการแรกตามลำดับ `ORDER` ของชุดวัดผลลับ ส่งด้วยสคริปต์วัดผล
> (`gpu2/common/evalrun.py`) ไปที่ `http://127.0.0.1:8080` บนเครื่องที่เช่า ซึ่งเป็น NGINX
> `least_conn` ตัวเดียวกับที่ใช้วัดทั้งหมด · `request_id` และ `x_upstream` **อ่านจาก response header
> `X-Request-Id` / `X-Upstream` ที่ NGINX ส่งกลับ ไม่ได้สร้างเอง**
>
> ตรงไปตรงมา: รายการชุดนี้ **ไม่ได้ส่งผ่านหน้าเว็บ** เพราะเว็บฝั่งเครื่องเราส่งเฉพาะ metadata
> (ดู `web/lib/dispatcher.ts` ฟังก์ชัน `callAi`) ยังไม่ได้ทำทางส่งไฟล์ภาพจริงไปเครื่อง GPU
> จึงไม่มี `evidence/gif/gpu-e2e.gif` ของฉากหน้าเว็บ — บันทึกไว้ใน `DELIVERY.md` แล้ว

| # | id | request_id | x_upstream | กลุ่ม | HTTP | อยู่ใน `nginx_access.log` | `$msec` | answer |
|---:|---|---|---|---|---:|---|---|---|
| 1 | `4c8e5c6b` | `813cbdd4ca4d362f17aa68172e139e69` | `127.0.0.1:8002` | GPU 1 | 200 | พบ | 1798027433.094 | {"label": "damaged", "p_pct": 81, "summary_len": 49} |
| 2 | `905da83f` | `78f4fe2e39759cda13407182414d161e` | `127.0.0.1:8002` | GPU 1 | 200 | พบ | 1798027433.094 | {"label": "damaged", "p_pct": 96, "summary_len": 49} |
| 3 | `8c4a2c2b` | `a45eb85995b09576b966be044f08def9` | `127.0.0.1:8001` | GPU 0 | 200 | พบ | 1798027433.114 | {"label": "damaged", "p_pct": 98, "summary_len": 49} |
| 4 | `2035b3c3` | `b76cf5bbd21c676a06e3904a58f74042` | `127.0.0.1:8001` | GPU 0 | 200 | พบ | 1798027433.109 | {"label": "damaged", "p_pct": 90, "summary_len": 49} |
| 5 | `231a45e1` | `350627db55d13bf764802fd1cbfb3f3b` | `127.0.0.1:8002` | GPU 1 | 200 | พบ | 1798027433.383 | {"label": "damaged", "p_pct": 77, "summary_len": 49} |
| 6 | `ec2f98ed` | `c2b5ccbcfc0e6bc17db80b2151985b07` | `127.0.0.1:8002` | GPU 1 | 200 | พบ | 1798027433.389 | {"label": "damaged", "p_pct": 56, "summary_len": 49} |
| 7 | `9709d708` | `99535d168cbbe1362fdee97d46fcdf21` | `127.0.0.1:8001` | GPU 0 | 200 | พบ | 1798027433.403 | {"label": "damaged", "p_pct": 67, "summary_len": 49} |
| 8 | `7cfc41f9` | `d556520f736acbf8e7ef213cc197f4b3` | `127.0.0.1:8001` | GPU 0 | 200 | พบ | 1798027433.408 | {"label": "damaged", "p_pct": 97, "summary_len": 49} |
| 9 | `d8f13e08` | `1aa5783ace82de4de9bcecf6ba10cb58` | `127.0.0.1:8002` | GPU 1 | 200 | พบ | 1798027433.678 | {"label": "damaged", "p_pct": 81, "summary_len": 49} |
| 10 | `f736f819` | `24d7bdc9bb47b4b0a601c1d02589a4e9` | `127.0.0.1:8002` | GPU 1 | 200 | พบ | 1798027433.684 | {"label": "damaged", "p_pct": 94, "summary_len": 49} |

## สรุปการตรวจซ้ำ

| | |
|---|---|
| จำนวนรายการ | 10 |
| `request_id` ที่หาไม่เจอใน `nginx_access.log` | **0** |
| จาก upstream กลุ่ม GPU 0 | 4 |
| จาก upstream กลุ่ม GPU 1 | 6 |
| ครบทั้ง 2 กลุ่ม GPU | ใช่ |
| ป้ายเครื่องในล็อก | `hw-42b-pnb19o` (ช่องสุดท้ายของทุกบรรทัดใน `nginx_access.log`) |

คำสั่งตรวจซ้ำเอง:

```bash
python3 - <<'PY'
import json
acc = {l.split('|')[0] for l in open('hw/results/serving/nginx_access.log', encoding='utf-8') if l.strip()}
rows = [json.loads(l) for l in open('hw/results/quality/predictions.jsonl', encoding='utf-8') if l.strip()]
print('พบใน access log', sum(1 for r in rows if r['request_id'] in acc), '/', len(rows))
PY
```
