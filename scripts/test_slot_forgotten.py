#!/usr/bin/env python3
"""ทดสอบตัวจับ "ช่องที่ยังเป็น 0 หลังรอบเติม" (slot_forgotten.find_forgotten + ข้อความ Telegram)

รัน: py scripts/test_slot_forgotten.py
คืน exit 1 ถ้าตรรกะผิด

เคสหลักคือของจริง 6 ธ.ค. 2026 ตู้ชลบุรี: แอดมินกดเติม/สลับ 23 ช่อง แต่ช่อง 009 OP-18 Box
ที่ใส่ไป 4 กล่องไม่ได้กด → ระบบเห็น 0 ค้างจากรอบก่อน ต้องเตือนตั้งแต่รอบเช้าวันนั้น

⚠️ จุดที่พังง่าย: ถ้าเผลอนับ "รอบปกติที่มีแต่ขายออก" เป็นรอบเติม จะเตือนทุกเที่ยงคืน
   แอดมินจะเลิกอ่าน — ต้องมีเคสคุมว่ารอบขายออกอย่างเดียวห้ามเตือน
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "deploy" / "scraper"))
sys.stdout.reconfigure(encoding="utf-8")

from slot_forgotten import find_forgotten, MIN_REFILLED  # noqa: E402
from telegram_alert import forgotten_refill_text, _th_short  # noqa: E402

fails = []


def check(name, got, want):
    ok = got == want
    print(f"  {'✓' if ok else '❌'} {name}")
    if not ok:
        print(f"      ได้ {got!r} · ควรเป็น {want!r}")
        fails.append(name)


M = "chukes04"
PREV_SYNC = "2026-12-05T18:20:00"      # รอบ 6 ธ.ค. 01:20 ไทย
EMPTY_AT = "2026-12-05T17:10:00"       # ช่อง 009 เริ่มว่าง 6 ธ.ค. 00:10 ไทย


def row(slot, pid, name, remain, cap=4, empty_since=None, machine=M):
    r = {"machine_id": machine, "slot_number": slot, "product_id": pid, "product_name": name,
         "sku_id": name.replace("One Piece ", "").replace(" Box", "") if name else None,
         "remain": remain, "max_capacity": cap}
    if empty_since is not None:
        r["empty_since"] = empty_since
    return r


print("── เคสจริง 6 ธ.ค. 2026 ตู้ชลบุรี ──")
prev = [
    row("002", 108, "One Piece OP - 08 Box", 4), row("003", 109, "One Piece OP - 09 Box", 4),
    row("004", 111, "One Piece OP - 11 Box", 4), row("005", 113, "One Piece OP - 13 Box", 4),
    row("006", 115, "One Piece OP - 15 Box", 3), row("007", 116, "One Piece OP - 16 Box", 4),
    row("008", 117, "One Piece OP - 17 Box", 4),
    row("009", 118, "One Piece OP - 18 Box", 0),            # ขายหมด 5 ธ.ค. 17:33
    row("010", None, None, 0, cap=0),                        # เลิกใช้ช่อง ไม่มีสินค้า
    row("015", 205, "One Piece EB - 05", 11, cap=12), row("016", 205, "One Piece EB - 05", 11, cap=12),
    row("023", 213, "One Piece OP - 13", 11, cap=12), row("047", 300, "YU-GI-OH! Chaos Origins", 4, cap=12),
    row("035", 218, "One Piece OP - 18", 12, cap=12),
]
cur = [
    row("002", 111, "One Piece OP - 11 Box", 4), row("003", 113, "One Piece OP - 13 Box", 4),
    row("004", 115, "One Piece OP - 15 Box", 3), row("005", 116, "One Piece OP - 16 Box", 4),
    row("006", 117, "One Piece OP - 17 Box", 4), row("007", 118, "One Piece OP - 18 Box", 4),
    row("008", 118, "One Piece OP - 18 Box", 4),
    row("009", 118, "One Piece OP - 18 Box", 0, empty_since=EMPTY_AT),   # ใส่ 4 กล่องแต่ไม่ได้กด
    row("010", None, None, 0, cap=0, empty_since="2026-09-01T01:38:00"),
    row("015", 205, "One Piece EB - 05", 12, cap=12), row("016", 205, "One Piece EB - 05", 12, cap=12),
    row("023", 213, "One Piece OP - 13", 12, cap=12), row("047", 300, "YU-GI-OH! Chaos Origins", 12, cap=12),
    row("035", 218, "One Piece OP - 18", 11, cap=12),                      # ขายไป 1 ระหว่างรอบ
]
found = find_forgotten(cur, prev)
check("ตู้ชลบุรีถูกจับ", list(found), [M])
info = found.get(M) or {"refilled": 0, "stuck": []}
check("นับรอบเติม = 7 สลับ(มีของ) + 4 เติม = 11 ช่อง", info["refilled"], 11)
check("ช่องค้างมีแค่ 009", [s["slot_number"] for s in info["stuck"]], ["009"])
check("009 ค้างจากก่อนรอบ (since_prev)", info["stuck"][0]["since_prev"] if info["stuck"] else None, True)
check("พก empty_since มาด้วย", info["stuck"][0].get("empty_since") if info["stuck"] else None, EMPTY_AT)
check("ช่อง 010 ที่ไม่มีสินค้า ไม่โผล่", any(s["slot_number"] == "010" for s in info["stuck"]), False)
check("ช่อง 035 ที่ยังมีของ ไม่โผล่", any(s["slot_number"] == "035" for s in info["stuck"]), False)

print("\n── รอบปกติ (มีแต่ขายออก) ห้ามเตือน ──")
prev2 = [row("007", 118, "One Piece OP - 18 Box", 4), row("008", 118, "One Piece OP - 18 Box", 4),
         row("009", 118, "One Piece OP - 18 Box", 1), row("035", 218, "One Piece OP - 18", 12, cap=12),
         row("036", 218, "One Piece OP - 18", 12, cap=12)]
cur2 = [row("007", 118, "One Piece OP - 18 Box", 4), row("008", 118, "One Piece OP - 18 Box", 3),
        row("009", 118, "One Piece OP - 18 Box", 0), row("035", 218, "One Piece OP - 18", 10, cap=12),
        row("036", 218, "One Piece OP - 18", 9, cap=12)]
check("ขายออกอย่างเดียว → ไม่มีตู้ถูกจับ", find_forgotten(cur2, prev2), {})

print("\n── เติมน้อยกว่าเกณฑ์ ไม่ถือเป็นรอบเติม ──")
prev3 = [row("015", 205, "One Piece EB - 05", 9, cap=12), row("016", 205, "One Piece EB - 05", 9, cap=12),
         row("009", 118, "One Piece OP - 18 Box", 0)]
cur3 = [row("015", 205, "One Piece EB - 05", 12, cap=12), row("016", 205, "One Piece EB - 05", 12, cap=12),
        row("009", 118, "One Piece OP - 18 Box", 0)]
check(f"เติม 2 ช่อง (< {MIN_REFILLED}) → ไม่เตือน", find_forgotten(cur3, prev3), {})
cur3b = cur3 + [row("017", 205, "One Piece EB - 05", 12, cap=12)]
prev3b = prev3 + [row("017", 205, "One Piece EB - 05", 9, cap=12)]
check(f"เติม {MIN_REFILLED} ช่องพอดี → เตือน", list(find_forgotten(cur3b, prev3b)), [M])

print("\n── หมดระหว่างรอบ ──")
prev4 = [row("015", 205, "One Piece EB - 05", 9, cap=12), row("016", 205, "One Piece EB - 05", 9, cap=12),
         row("017", 205, "One Piece EB - 05", 9, cap=12),
         row("007", 118, "One Piece OP - 18 Box", 2),           # ยังมี 2 ตอนรอบก่อน
         row("009", 118, "One Piece OP - 18 Box", 0)]
cur4 = [row("015", 205, "One Piece EB - 05", 12, cap=12), row("016", 205, "One Piece EB - 05", 12, cap=12),
        row("017", 205, "One Piece EB - 05", 12, cap=12),
        row("007", 118, "One Piece OP - 18 Box", 0),            # หมดระหว่างรอบ
        row("009", 118, "One Piece OP - 18 Box", 0)]
st = find_forgotten(cur4, prev4)[M]["stuck"]
check("ติดทั้ง 2 ช่อง · ค้างจากก่อนรอบขึ้นก่อน", [(s["slot_number"], s["since_prev"]) for s in st],
      [("009", True), ("007", False)])

print("\n── ขอบเขตอื่น ──")
prev5 = [row("015", 205, "One Piece EB - 05", 9, cap=12), row("016", 205, "One Piece EB - 05", 9, cap=12),
         row("017", 205, "One Piece EB - 05", 9, cap=12), row("028", 216, "One Piece OP - 16", 0, cap=12)]
cur5 = [row("015", 205, "One Piece EB - 05", 12, cap=12), row("016", 205, "One Piece EB - 05", 12, cap=12),
        row("017", 205, "One Piece EB - 05", 12, cap=12),
        row("028", 219, "One Piece OP - 19", 0, cap=12),            # เปลี่ยนสินค้าในหลังบ้านแต่ยัง 0
        row("099", 999, "Something New", 0, cap=12)]                 # ช่องใหม่ ไม่มีฐานเทียบ
st5 = find_forgotten(cur5, prev5)[M]["stuck"]
check("เปลี่ยนสินค้าแล้วยัง 0 (รอบก่อนก็ 0) → ค้างจากก่อนรอบ",
      [(s["slot_number"], s["since_prev"]) for s in st5], [("028", True)])
check("ช่องใหม่ที่ไม่เคยเห็น ไม่โผล่", any(s["slot_number"] == "099" for s in st5), False)

prev6 = [{"machine_id": "chukes01", "slot_number": "9", "product_id": 1, "product_name": "X Box", "remain": 0},
         {"machine_id": "chukes01", "slot_number": "1", "product_id": 2, "product_name": "A", "remain": 1},
         {"machine_id": "chukes01", "slot_number": "2", "product_id": 3, "product_name": "B", "remain": 1},
         {"machine_id": "chukes01", "slot_number": "3", "product_id": 4, "product_name": "C", "remain": 1}]
cur6 = [{"machine_id": "chukes01", "slot_number": 9, "product_id": 1, "product_name": "X Box", "remain": 0},
        {"machine_id": "chukes01", "slot_number": 1, "product_id": 2, "product_name": "A", "remain": 12},
        {"machine_id": "chukes01", "slot_number": 2, "product_id": 3, "product_name": "B", "remain": 12},
        {"machine_id": "chukes01", "slot_number": 3, "product_id": 4, "product_name": "C", "remain": 12}]
check("เลขช่องคนละชนิด (9 กับ '9') จับคู่ได้", [s["slot_number"] for s in find_forgotten(cur6, prev6)["chukes01"]["stuck"]], [9])

cur7 = [dict(r, remain=None) if r["slot_number"] == "009" else r for r in cur]
check("remain เป็น None ถือว่า 0 ไม่ระเบิด", [s["slot_number"] for s in find_forgotten(cur7, prev)[M]["stuck"]], ["009"])

check("แยกตู้: ตู้อื่นที่ไม่มีรอบเติม ไม่ติดไปด้วย",
      list(find_forgotten(cur + [row("009", 118, "One Piece OP - 18 Box", 0, machine="chukes02")],
                          prev + [row("009", 118, "One Piece OP - 18 Box", 0, machine="chukes02")])), [M])

print("\n── ข้อความ Telegram ──")
check("แปลงเวลา UTC → ไทย", _th_short(EMPTY_AT), "6 ธ.ค. 00:10")
check("แปลงเวลามี microsecond", _th_short("2026-12-13T17:11:15.411259"), "14 ธ.ค. 00:11")
check("เวลาพัง → None ไม่ระเบิด", _th_short("ไม่ใช่เวลา"), None)
txt = forgotten_refill_text(M, "ตู้ที่ 4 (chukes04) · เซ็นทรัลชลบุรี", 11, info["stuck"], "2026-12-06T03:01:00")
check("มีชื่อตู้", "เซ็นทรัลชลบุรี" in txt, True)
check("มีเลขช่องกับชื่อสินค้า", "<code>009</code> One Piece OP - 18 Box" in txt, True)
check("บอกว่าว่างตั้งแต่เมื่อไหร่ (เวลาไทย)", "ว่างตั้งแต่ 6 ธ.ค. 00:10" in txt, True)
check("มีคำแนะนำให้กดเติมในหลังบ้าน", "กดเติมในหลังบ้าน" in txt, True)
check("เวลาซิงค์เป็นไทย", "ตรวจพบจากการซิงค์ 6 ธ.ค. 10:01" in txt, True)
txt2 = forgotten_refill_text(M, None, 3, [{"slot_number": "007", "product_name": "One Piece OP - 18 Box",
                                           "since_prev": False},
                                          {"slot_number": "028", "sku_id": "PKM M5 Abyss Eye",
                                           "since_prev": True, "empty_since": None}])
check("ไม่มีชื่อตู้ → ใช้รหัส", "ตู้ chukes04" in txt2, True)
check("หมดระหว่างรอบ → ป้ายตรง", "<code>007</code> One Piece OP - 18 Box · หมดระหว่างรอบนี้" in txt2, True)
check("ไม่มี empty_since → ป้ายสำรอง ไม่ระเบิด", "ว่างค้างจากก่อนรอบ" in txt2, True)
check("ไม่มีชื่อสินค้า → ใช้รหัสที่แอดมินคุ้น", "PKM Ghost" in txt2, True)

print()
if fails:
    print(f"❌ ไม่ผ่าน {len(fails)} ข้อ: {' · '.join(fails)}")
    sys.exit(1)
print("✅ ผ่านครบทุกข้อ")
