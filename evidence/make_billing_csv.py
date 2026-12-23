#!/usr/bin/env python3
"""make_billing_csv.py — สร้าง vast_billing.csv จากรายการค่าเช่าจริงของบัญชีนั้น

    python credentials/make_billing_csv.py a
    python credentials/make_billing_csv.py b

เรียก endpoint เดียวกับที่หน้า Billing ของ Vast ใช้ (ดักมาจาก network ของหน้าเว็บจริง):
    GET /api/v0/charges/?after_token=null&limit=...&latest_first=true&format="tree"
        &select_filters={"day":{"gte":<dayno>,"lte":<dayno>}}
"day" เป็นเลขวันแบบ epoch-day (floor(epoch/86400))

เอาต์พุต: work/track-<x>/evidence/vast_billing.csv
ตรวจเสมอว่ามีแถวของ instance ที่เช่าจริง ไม่งั้นถือว่าใช้ไม่ได้
"""
import csv
import json
import sys
import time
from pathlib import Path

import requests
import yaml

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
CFG = ROOT / "credentials" / "config.yaml"
INSTANCE_ID = {"a": 67456271, "b": 67456300}


def flatten(obj, out, depth=0):
    """charges คืนมาเป็นโครงต้นไม้ — คลี่ให้เป็นแถวแบน"""
    if isinstance(obj, dict):
        if any(k in obj for k in ("instance_id", "id", "amount", "charge")):
            out.append(obj)
        for v in obj.values():
            if isinstance(v, (dict, list)):
                flatten(v, out, depth + 1)
    elif isinstance(obj, list):
        for v in obj:
            flatten(v, out, depth + 1)


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("a", "b"):
        print(__doc__)
        return 2
    acc = sys.argv[1]
    cfg = yaml.safe_load(CFG.read_text(encoding="utf-8"))
    key = cfg["vast"][acc]["api_key"]
    iid = INSTANCE_ID[acc]
    out = ROOT / "work" / f"track-{acc}" / "evidence"
    out.mkdir(parents=True, exist_ok=True)

    today = int(time.time()) // 86400
    params = {
        "after_token": "null", "limit": 500, "latest_first": "true", "format": '"tree"',
        "select_filters": json.dumps({"day": {"gte": today - 10, "lte": today + 1}}),
    }
    r = requests.get("https://console.vast.ai/api/v0/charges/",
                     headers={"Authorization": "Bearer " + key}, params=params, timeout=40)
    print(f"  HTTP {r.status_code} · {len(r.content)} ไบต์")
    if r.status_code != 200:
        print("  ", r.text[:300])
        return 1

    raw = out / "vast_charges_raw.json"
    raw.write_text(json.dumps(r.json(), ensure_ascii=False, indent=1), encoding="utf-8")

    rows = []
    flatten(r.json(), rows)
    # เก็บเฉพาะแถวที่เป็นรายการจริง และตัดคีย์ที่เป็นโครงสร้างซ้อนออก
    clean = []
    for x in rows:
        c = {k: v for k, v in x.items() if not isinstance(v, (dict, list))}
        if c:
            clean.append(c)
    if not clean:
        print("  ❌ ไม่มีแถวในผลลัพธ์")
        return 1

    cols = []
    for c in clean:
        for k in c:
            if k not in cols:
                cols.append(k)
    dst = out / "vast_billing.csv"
    with dst.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(clean)

    txt = dst.read_text(encoding="utf-8")
    ok = str(iid) in txt
    print(f"  {'✅' if ok else '❌'} {dst.relative_to(ROOT)} · {len(clean)} แถว · "
          f"{'พบ' if ok else 'ไม่พบ'} instance {iid}")
    print(f"     คอลัมน์: {', '.join(cols[:12])}")
    for line in txt.splitlines():
        if str(iid) in line:
            print(f"     แถวเครื่องเรา: {line[:220]}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
