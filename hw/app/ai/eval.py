#!/usr/bin/env python3
"""eval.py - รันชุดวัดผลผ่าน NGINX 127.0.0.1:8080 เขียน predictions.jsonl
ทุกบรรทัดมี request_id (จับคู่ 1:1 กับ nginx_access.log) · ใช้ engine ของ loadgen/loadgen.py

  SEED=... python3 eval.py --track A --manifest manifest.json --out predictions.jsonl
(ตัวเลือกอื่นเหมือน loadgen.py eval: --nonce --concurrency --host --port --api-key ...)
"""
import os, sys, random

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "loadgen"))


def main():
    import loadgen
    if any(x in ("-h", "--help") for x in sys.argv[1:]):
        print(__doc__)
        sys.argv = [sys.argv[0], "eval", "--help"]
        loadgen.main()
        return
    seed = os.environ.get("SEED")
    if not seed:
        sys.exit("ต้องตั้ง env SEED")
    random.seed(int(seed))
    sys.argv = [sys.argv[0], "eval"] + sys.argv[1:]
    loadgen.main()


if __name__ == "__main__":
    main()
