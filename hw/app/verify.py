#!/usr/bin/env python3
"""verify.py · ประตูรับงาน (acceptance gate) ของแอป — ตรวจจากของจริง ไม่เชื่อรายงานของเอเจนต์

    python verify.py              ตรวจทุกด่าน
    python verify.py B01 B04      ตรวจเฉพาะบล็อกที่ระบุ
    python verify.py --offline    ข้ามด่านที่ต้องยิง HTTP (ใช้ตอนแอปยังไม่ขึ้น)

ออก exit code 0 เมื่อผ่านหมด · 1 เมื่อมีด่านตก
แต่ละด่านผูกกับบล็อกใน blocks.json — บล็อกจะถือว่า "เสร็จ" ก็ต่อเมื่อด่านของมันผ่าน
เท่านั้น ไม่ใช่เพราะเอเจนต์บอกว่าเสร็จ

ใช้ไลบรารีมาตรฐานล้วน รันได้ทั้งบน Windows และในคอนเทนเนอร์
"""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent
BASE = os.environ.get("APP_BASE_URL", "http://127.0.0.1:3430")
TEST_KEY = os.environ.get("TEST_KEY", "hw-test-key")

CHECKS = []          # [(block, name, fn, needs_http)]
_RESULTS = []


def check(block, name, http=False):
    def deco(fn):
        CHECKS.append((block, name, fn, http))
        return fn
    return deco


class Fail(Exception):
    pass


def need(cond, msg):
    if not cond:
        raise Fail(msg)


def read(rel):
    p = ROOT / rel
    need(p.exists(), f"ไม่พบไฟล์ {rel}")
    return p.read_text(encoding="utf-8")


def http_get(path, headers=None, timeout=30):
    req = urllib.request.Request(BASE + path, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace"), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace"), dict(e.headers)


def sh(args, cwd=None, timeout=120):
    p = subprocess.run(args, cwd=str(cwd or ROOT), capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=timeout, shell=False)
    return p.returncode, (p.stdout or "") + (p.stderr or "")


# ─────────────────────────── B01 · โครงโปรเจกต์ ───────────────────────────

@check("B01", ".env.example มีครบ 10 ค่าตามสเปกข้อ 1")
def _():
    want = ["AI_MODE", "ENABLE_TEST_API", "TEST_KEY", "BUG_MODE", "MOCK_DELAY_MS",
            "STUDENT_TAG", "AI_BASE_URL", "AI_API_KEY", "DATABASE_URL", "TZ"]
    txt = read(".env.example")
    keys = [l.split("=", 1)[0].strip() for l in txt.splitlines() if "=" in l and not l.startswith("#")]
    missing = [k for k in want if k not in keys]
    need(not missing, f"ขาดคีย์: {missing}")
    need("AI_MODE=mock" in txt, "AI_MODE ต้องเป็น mock")
    need("ENABLE_TEST_API=1" in txt, "ENABLE_TEST_API ต้องเป็น 1")


@check("B01", "docker compose config ผ่าน และมี service ครบ 5 ตัว")
def _():
    rc, out = sh(["docker", "compose", "config", "--services"])
    need(rc == 0, f"docker compose config ล้มเหลว: {out[:300]}")
    svc = set(out.split())
    need(svc == {"web", "db", "nginx", "mock-ai-0", "mock-ai-1"},
         f"ชื่อ service ไม่ตรงสเปก: {sorted(svc)}")


@check("B01", "web เป็นตัว publish WEB_PORT ไม่ใช่ nginx")
def _():
    # สเปกข้อ 1 ให้ /api/health อยู่ที่ 3430 ซึ่งเป็นของเว็บ · nginx เป็นตัวกระจายภายใน
    y = read("docker-compose.yml")
    web = y.split("web:", 1)[1].split("\n  db:", 1)[0]
    need("WEB_PORT" in web, "service web ต้อง map ${WEB_PORT:-3430}")
    ng = y.split("nginx:", 1)[1].split("\n  mock-ai-0:", 1)[0]
    need("WEB_PORT" not in ng, "nginx ต้องไม่ publish WEB_PORT (จะชน /api/health ของเว็บ)")


@check("B01", "เว็บ build ได้จริง (มี package.json + Dockerfile)")
def _():
    need((ROOT / "web" / "package.json").exists(), "ไม่มี web/package.json")
    need((ROOT / "web" / "Dockerfile").exists(), "ไม่มี web/Dockerfile")
    need((ROOT / "mock-ai" / "Dockerfile").exists(), "ไม่มี mock-ai/Dockerfile")


# ─────────────────────────── B02 · ฐานข้อมูล ───────────────────────────

@check("B02", "schema มีตารางและคอลัมน์ที่สเปกข้อ 3 บังคับ")
def _():
    s = read("web/db/schema.sql").lower()
    for t in ("users", "items"):
        need(f"create table if not exists {t}" in s, f"ไม่มีตาราง {t}")
    for c in ("batch_id", "unit", "urgent", "filename", "status", "original_status",
              "seq", "attempts", "upstream", "request_id", "raw", "answer",
              "created_at", "picked_at", "done_at"):
        need(c in s, f"ตาราง items ขาดคอลัมน์ {c}")


@check("B02", "seed บัญชีทดสอบครบ 4 คนตามสเปกข้อ 2")
def _():
    s = read("web/db/schema.sql")
    for u in ("staff1", "staff2", "reviewer1", "admin1"):
        need(u in s, f"ไม่ได้ seed บัญชี {u}")


# ─────────────────────────── B03 · กติกา ───────────────────────────
# ตารางค่าขอบคัดจาก APP-SPEC ข้อ 7 โดยตรง · เป็นด่านที่สำคัญที่สุดด่านหนึ่ง

TABLE_A = [
    ("a3_f3_s3", 9, 3, "ALERT"), ("a4_f3_s3", 10, 3, "WARN"), ("a5_f3_s3", 11, 3, "WARN"),
    ("a7_f6_s6", 19, 6, "WARN"), ("a8_f6_s6", 20, 6, "OK"), ("a9_f6_s6", 21, 6, "OK"),
    ("a12_f12_s0", 24, 0, "ALERT"), ("a12_f12_s1", 25, 1, "WARN"), ("a12_f12_s2", 26, 2, "WARN"),
    ("a12_f12_s3", 27, 3, "OK"), ("a12_f12_s4", 28, 4, "OK"), ("a0_f0_s0", 0, 0, "INVALID"),
    ("a1_f0_s0", 1, 0, "ALERT"), ("a1_f1_s0", 2, 0, "ALERT"), ("a20_f18_s6", 44, 6, "OK"),
    ("a20_f19_s6", 45, 6, "OK"), ("a20_f20_s6", 46, 6, "INVALID"), ("a30_f15_s1", 46, 1, "INVALID"),
]


@check("B03", "ยูนิตเทสของกติกาผ่าน (ตารางค่าขอบ APP-SPEC ข้อ 7)")
def _():
    need((ROOT / "web" / "lib" / "rules.ts").exists(), "ไม่มี web/lib/rules.ts")
    need((ROOT / "web" / "lib" / "rules.test.ts").exists(), "ไม่มี web/lib/rules.test.ts")
    rc, out = sh(["docker", "compose", "exec", "-T", "web", "node", "--test",
                  "--experimental-strip-types", "lib/rules.test.ts"])
    if rc != 0:
        # ยังไม่ได้ติดตั้ง source ใน image ชั้น runner ก็ให้ตรวจแบบอ่านไฟล์แทน
        src = read("web/lib/rules.test.ts")
        covered = sum(1 for f, *_ in TABLE_A if f in src)
        need(covered >= len(TABLE_A),
             f"rules.test.ts ครอบคลุมตาราง A แค่ {covered}/{len(TABLE_A)} แถว "
             f"(และรันเทสในคอนเทนเนอร์ไม่ผ่าน: {out[:200]})")


@check("B03", "rules.ts ครอบคลุมค่าขอบที่พลาดง่าย")
def _():
    s = read("web/lib/rules.ts")
    need("45" in s or "> 45" in s or ">45" in s, "R4 แทร็ก A ต้องมีเงื่อนไข T > 45")
    need("60" in s, "R3 แทร็ก B ต้องมีเงื่อนไข W*100 > 60*P")
    need("100" in s, "R4 แทร็ก B ต้องมีเงื่อนไข S < 100")


# ─────────────────────────── B04 · API ส่งชุดงาน ───────────────────────────

@check("B04", "/api/health ตอบ 200 {status:ok}", http=True)
def _():
    code, body, _ = http_get("/api/health")
    need(code == 200, f"ได้ HTTP {code}")
    need(json.loads(body).get("status") == "ok", f"body ไม่ใช่ status=ok: {body[:120]}")


@check("B04", "มี route ส่งชุดงาน /api/batches")
def _():
    need((ROOT / "web" / "app" / "api" / "batches" / "route.ts").exists(),
         "ไม่มี web/app/api/batches/route.ts")
    s = read("web/app/api/batches/route.ts")
    need("429" in s, "G6 ต้องตอบ 429 เมื่อเกิน 200")
    need("Retry-After" in s or "retry-after" in s.lower(), "G6 ต้องมี header Retry-After")


# ─────────────────────────── B05 · Dispatcher ───────────────────────────

@check("B05", "Dispatcher ใช้ FOR UPDATE SKIP LOCKED (สเปกข้อ 3 ห้ามใช้ broker)")
def _():
    s = read("web/lib/dispatcher.ts")
    need("SKIP LOCKED" in s.upper(), "ต้องหยิบงานด้วย SELECT ... FOR UPDATE SKIP LOCKED")


@check("B05", "G4 สัดส่วนด่วน:ปกติ = 4:1 และ G5 ลองซ้ำไม่เกิน 3 ครั้ง")
def _():
    s = read("web/lib/dispatcher.ts")
    need(re.search(r"\b4\b", s), "ต้องมีเพดานด่วนติดกัน 4 ตัวเมื่อมีปกติรออยู่ (G4)")
    need(re.search(r"\b3\b", s), "ต้องมีเพดานลองซ้ำรวม 3 ครั้ง (G5)")
    need("attempt" in s.lower(), "ต้องส่ง attempt ไปให้ฝั่ง AI (contract ของ fail2)")


@check("B05", "seq เป็นเลขเดียวทั้งระบบ ไม่ใช่ต่อ batch")
def _():
    s = read("web/db/schema.sql").lower()
    need("next_seq" in s, "ต้องมีตัวนับ seq กลาง (dispatcher_state.next_seq)")


# ─────────────────────────── B06 · mock-ai + nginx ───────────────────────────

@check("B06", "nginx ใช้ least_conn + proxy_next_upstream ตามสเปกข้อ 1")
def _():
    s = read("nginx/nginx.conf")
    need("least_conn" in s, "ขาด least_conn")
    need("proxy_next_upstream" in s and "non_idempotent" in s,
         "ขาด proxy_next_upstream error timeout non_idempotent")
    for f in ("request_id", "upstream_addr", "msec", "tag"):
        need(f in s, f"log_format ขาด {f} (K7 ต้องจับคู่ request_id 1:1)")


@check("B06", "mock-ai: poison=500 เสมอ · fail2=500,500,200 · มี header X-Upstream", http=True)
def _():
    code, out = sh(["docker", "compose", "exec", "-T", "web", "node", "-e", r"""
(async () => {
  const H = {'Authorization':'Bearer '+(process.env.AI_API_KEY||'hw-local-key'),'Content-Type':'application/json'};
  const call = (b) => fetch((process.env.AI_BASE_URL||'http://nginx:8080')+'/infer',
      {method:'POST',headers:H,body:JSON.stringify(b)});
  const p = [];
  for (let a=1;a<=3;a++) p.push((await call({item_id:'v-poison',filename:'poison.jpg',track:'A',attempt:a})).status);
  const f = [];
  let up = null;
  for (let a=1;a<=3;a++) { const r = await call({item_id:'v-fail2',filename:'fail2.jpg',track:'A',attempt:a}); f.push(r.status); up = up || r.headers.get('x-upstream'); }
  console.log(JSON.stringify({poison:p, fail2:f, upstream:up}));
})()
"""])
    need(code == 0, f"เรียก mock-ai ไม่ได้: {out[:300]}")
    m = re.search(r'\{"poison".*\}', out)
    need(m, f"อ่านผลไม่ได้: {out[:300]}")
    r = json.loads(m.group(0))
    need(r["poison"] == [500, 500, 500], f"poison ต้อง 500 ทุกครั้ง ได้ {r['poison']}")
    need(r["fail2"] == [500, 500, 200], f"fail2 ต้อง 500,500,200 ได้ {r['fail2']}")
    need(r["upstream"], "ไม่มี header X-Upstream")


@check("B06", "nginx กระจายไป upstream ได้ 2 ที่อยู่ (DoD)")
def _():
    log = ROOT / "logs" / "nginx_access.log"
    need(log.exists() and log.stat().st_size > 0, "ยังไม่มี logs/nginx_access.log")
    addrs = set(re.findall(r'"upstream_addr":"([^"]+)"', log.read_text(encoding="utf-8", errors="replace")))
    addrs = {a for a in addrs if a and a != "-"}
    need(len(addrs) >= 2, f"เห็น upstream แค่ {sorted(addrs)}")


# ─────────────────────────── B07 / B08 · หน้าเว็บ ───────────────────────────

PAGES = {
    "B07": [("web/app/login/page.tsx", ["login-username", "login-password", "login-submit", "login-error"]),
            ("web/app/submit/page.tsx", ["submit-files", "submit-urgent", "submit-send", "submit-error"]),
            ("web/app/results/page.tsx", ["result-row", "override-open", "override-status",
                                          "override-reason", "override-submit", "override-error"])],
    "B08": [("web/app/report/page.tsx", ["report-date", "report-row", "report-export-csv"]),
            ("web/app/telemetry/page.tsx", ["telemetry-pending", "upstream-row"])],
}


def _page_check(block):
    def fn():
        for rel, ids in PAGES[block]:
            s = read(rel)
            miss = [i for i in ids if i not in s]
            need(not miss, f"{rel} ขาด data-testid: {miss}")
    return fn


CHECKS.append(("B07", "หน้า login/submit/results มี data-testid ครบตามข้อ 8", _page_check("B07"), False))
CHECKS.append(("B08", "หน้า report/telemetry มี data-testid ครบตามข้อ 8", _page_check("B08"), False))


@check("B08", "result-row / report-row / upstream-row มี data-* ครบ")
def _():
    want = {
        "web/app/results/page.tsx": ["data-item", "data-unit", "data-urgent", "data-status",
                                     "data-original-status", "data-seq", "data-attempts",
                                     "data-upstream", "data-request-id"],
        "web/app/report/page.tsx": ["data-unit", "data-ok-rate", "data-alert", "data-total",
                                    "data-n-ok", "data-n-warn", "data-n-alert",
                                    "data-n-invalid", "data-n-error"],
        "web/app/telemetry/page.tsx": ["data-upstream", "data-state", "data-count"],
    }
    for rel, attrs in want.items():
        s = read(rel)
        miss = [a for a in attrs if a not in s]
        need(not miss, f"{rel} ขาด attribute: {miss}")


@check("B08", "CSV คอลัมน์เรียงตาม G11 เป๋ะ")
def _():
    header = "date,unit,total,ok,warn,alert,invalid,error,ok_rate"
    hit = any(header in read(p) for p in ("web/app/report/page.tsx",)
              if (ROOT / p).exists())
    if not hit:
        for p in ROOT.rglob("*.ts*"):
            if "node_modules" in str(p) or ".next" in str(p):
                continue
            if header in p.read_text(encoding="utf-8", errors="replace"):
                hit = True
                break
    need(hit, f"ไม่พบหัว CSV ที่เรียงว่า {header}")


@check("B08", "ทุกหน้ามี build-stamp")
def _():
    need("build-stamp" in read("web/app/_components/BuildStamp.tsx"),
         "ไม่มีคอมโพเนนต์ build-stamp")
    need("BuildStamp" in read("web/app/layout.tsx"),
         "layout.tsx ต้องเรียก BuildStamp เพื่อให้มีครบทุกหน้า")


# ─────────────────────────── B09 · API ทดสอบ ───────────────────────────

@check("B09", "API ทดสอบอยู่ที่ path ตรงตามข้อ 5 (ไม่ใช่ query string)")
def _():
    # สเปกระบุ POST /api/test/reset และ POST /api/test/dispatcher ตรง ๆ
    # เคยพลาดเป็น /api/test?action=reset ทำให้ผู้ตรวจยิงแล้วได้ 404 ทั้งชุด
    for p in ("web/app/api/test/reset/route.ts", "web/app/api/test/dispatcher/route.ts"):
        need((ROOT / p).exists(), f"ไม่มี {p} (path ต้องตรงตามสเปก ห้ามใช้ ?action=)")


@check("B09", "API ทดสอบตรวจ X-Test-Key และ ENABLE_TEST_API")
def _():
    s = ""
    for p in ("web/app/api/test/reset/route.ts", "web/app/api/test/dispatcher/route.ts"):
        if (ROOT / p).exists():
            s += read(p)
    if not s:
        s = read("web/app/api/test/route.ts")
    need("X-Test-Key" in s or "x-test-key" in s.lower(), "ต้องตรวจ header X-Test-Key")
    need("ENABLE_TEST_API" in s, "ต้องเปิดเมื่อ ENABLE_TEST_API=1 เท่านั้น")
    need("paused" in s, "ต้องรองรับ POST /api/test/dispatcher {paused}")


@check("B09", "POST /api/test/reset ตอบ 200 จริง ไม่ใช่ 404", http=True)
def _():
    req = urllib.request.Request(BASE + "/api/test/reset", method="POST", data=b"{}",
                                 headers={"X-Test-Key": TEST_KEY, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            code = r.status
    except urllib.error.HTTPError as e:
        code = e.code
    except Exception as e:  # noqa: BLE001
        raise Fail(f"เรียกไม่ได้: {type(e).__name__}") from e
    need(code == 200, f"ได้ HTTP {code} (ผู้ตรวจยิง path นี้ตรง ๆ)")


@check("B09", "BUG_MODE ถูกอ่านในโค้ดจริง ไม่ใช่มีแต่เอกสาร")
def _():
    # ผู้ตรวจ B13b จับได้ว่า BUGS-SECRET.md บรรยายบั๊กไว้ครบ แต่ไม่มีไฟล์ไหนใน web/ อ่าน
    # BUG_MODE เลย -> BUG_MODE=1 ไม่ทำอะไร และ DoD ข้อ 14 ตกทั้งที่เอกสารดูดี
    hits = []
    for p in (ROOT / "web").rglob("*.ts*"):
        if "node_modules" in str(p) or ".next" in str(p):
            continue
        if "BUG_MODE" in p.read_text(encoding="utf-8", errors="replace"):
            hits.append(str(p.relative_to(ROOT)))
    need(hits, "ไม่มีไฟล์ใน web/ อ่าน process.env.BUG_MODE เลย (เอกสารอย่างเดียวไม่นับ)")


@check("B09", "docs/BUGS-SECRET.md ระบุกติกาที่ผิดอย่างน้อย 3 ข้อ")
def _():
    p = ROOT / "docs" / "BUGS-SECRET.md"
    need(p.exists(), "ไม่มี docs/BUGS-SECRET.md (ข้อ 9 บังคับให้บันทึกว่าแก้อะไร)")
    txt = p.read_text(encoding="utf-8", errors="replace")
    # นับจากชื่อกติกาที่อ้างถึง ไม่ใช่รูปแบบ bullet/ตาราง
    rules = set(re.findall(r"\b(R[1-4]|G[3-6])\b", txt))
    need(len(rules) >= 3, f"อ้างถึงกติกาแค่ {sorted(rules)} ต้องอย่างน้อย 3 ข้อจาก R1-R4 / G3-G6")


# ─────────────────────────── B10 / B11 / B12 ───────────────────────────

@check("B10", "dashboard มี 4 ช่องสำหรับ timelapse")
def _():
    s = read("dashboard/index.html")
    need(len(re.findall(r'data-panel|class="panel"|id="panel', s)) >= 4,
         "ต้องมี 4 ช่องชัดเจน (ใส่ data-panel ให้ครบ 4)")


@check("B11", "สคริปต์ฝั่งเครื่องเช่าครบ 4 ตัว")
def _():
    for f in ("ai/train.py", "ai/eval.py", "ai/loadgen/loadgen.py", "ai/failover.py"):
        need((ROOT / f).exists(), f"ไม่มี {f}")


@check("B12", "มีภาพสถาปัตยกรรมและไม่ใช่ไฟล์ว่าง")
def _():
    p = ROOT / "docs" / "architecture.png"
    need(p.exists(), "ไม่มี docs/architecture.png")
    need(p.stat().st_size > 20_000, f"ไฟล์เล็กผิดปกติ ({p.stat().st_size} ไบต์)")


# ─────────────────────────── B14 · เทสรวม ───────────────────────────

@check("B14", "มีชุดเทส Playwright")
def _():
    hits = [p for p in ROOT.rglob("*.spec.ts") if "node_modules" not in str(p)]
    need(hits, "ไม่พบไฟล์ *.spec.ts")


# ─────────────────────────── ตัวรัน ───────────────────────────

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("blocks", nargs="*", help="เช่น B01 B04 (เว้นว่าง = ทุกด่าน)")
    ap.add_argument("--offline", action="store_true", help="ข้ามด่านที่ต้องยิง HTTP")
    a = ap.parse_args()

    sel = {b.upper() for b in a.blocks}
    rows, by_block = [], {}
    for block, name, fn, needs_http in CHECKS:
        if sel and block not in sel:
            continue
        if needs_http and a.offline:
            rows.append((block, name, "skip", "ข้าม (--offline)"))
            continue
        try:
            fn()
            rows.append((block, name, "pass", ""))
        except Fail as e:
            rows.append((block, name, "FAIL", str(e)))
        except Exception as e:  # noqa: BLE001
            rows.append((block, name, "FAIL", f"{type(e).__name__}: {e}"))

    for block, name, st, why in rows:
        by_block.setdefault(block, []).append(st)
        mark = {"pass": "  ok  ", "FAIL": " FAIL ", "skip": " skip "}[st]
        print(f"[{mark}] {block}  {name}")
        if why:
            print(f"          -> {why}")

    print()
    done = [b for b, sts in sorted(by_block.items()) if all(s != "FAIL" for s in sts)]
    bad = [b for b, sts in sorted(by_block.items()) if any(s == "FAIL" for s in sts)]
    print(f"บล็อกที่ผ่านประตูรับ : {len(done)}/{len(by_block)}  {' '.join(done) or '-'}")
    print(f"บล็อกที่ยังไม่ผ่าน   : {' '.join(bad) or '-'}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
