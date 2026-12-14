#!/usr/bin/env python3
"""ทดสอบหน่วยของช่องกล่องในตัวติดตามการเติม (slot_tracking) และตัวซ่อม (recompute_refill_events)

รัน: py scripts/test_slot_tracking_units.py
คืน exit 1 ถ้าคิดหน่วยผิด

บั๊กที่คุม (เจอ 14 ธ.ค. 2026 · ตู้ชลบุรี ช่อง 009):
    แถวขายเก็บจำนวนเป็น "ซอง" เสมอ (1 กล่อง OP = 24) แต่ remain ของช่องกล่องเป็น "กล่อง"
    สูตร qty_added = (after − before) + sold เอาสองหน่วยมาบวกกัน →
    ขายออก 3 กล่อง (before 4 → after 1 · sold 72 ซอง) กลายเป็น "เติม 69"
    ต้องแปลง 72 ซอง → 3 กล่อง ก่อน แล้วจะได้ (1 − 4) + 3 = 0 = ไม่มีการเติม
"""
import pathlib
import sys
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "deploy" / "scraper"))
sys.path.insert(0, str(ROOT / "deploy" / "agents"))
sys.stdout.reconfigure(encoding="utf-8")

from slot_tracking import _sold_in_slot_units, _build_vms_events  # noqa: E402
import recompute_refill_events as rc  # noqa: E402

fails = []


def check(name, got, want):
    ok = got == want
    print(f"  {'✓' if ok else '❌'} {name}")
    if not ok:
        print(f"      ได้ {got!r} · ควรเป็น {want!r}")
        fails.append(name)


PPB = {"OP 18": 24, "PKM Ninja": 30, "NRT Jin - 2": 10}

print("── แปลงหน่วย ──")
check("ช่องกล่อง 72 ซอง → 3 กล่อง", _sold_in_slot_units(72, True, "OP 18", PPB), 3)
check("ช่องกล่อง 24 ซอง → 1 กล่อง", _sold_in_slot_units(24, True, "OP 18", PPB), 1)
check("ช่องซอง ไม่แปลง", _sold_in_slot_units(5, False, "OP 18", PPB), 5)
check("ขาย 0 → 0", _sold_in_slot_units(0, True, "OP 18", PPB), 0)
check("ไม่รู้ซองต่อกล่อง → คงเดิม ไม่เดา", _sold_in_slot_units(24, True, "ไม่มีในตาราง", PPB), 24)
check("sku_id ว่าง → คงเดิม", _sold_in_slot_units(24, True, None, PPB), 24)
check("ตัวซ่อมใช้กติกาเดียวกัน", rc.sold_in_slot_units(72, True, "OP 18", PPB), 3)
check("ตัวซ่อม: ช่องซองไม่แปลง", rc.sold_in_slot_units(12, False, "OP 18", PPB), 12)

print("\n── ตัวติดตาม: เคสจริง 5 ธ.ค. ช่อง 009 ชลบุรี ──")
BASE = {"platform": "vms", "grain": "slot", "detected_by": "test", "session_id": None,
        "synced_at": "2026-12-05T09:54:00"}
PREV_T = {"chukes04": datetime(2026, 12, 5, 3, 0, tzinfo=timezone.utc)}


def rec(slot, pid, name, sku, remain, cap=4):
    return {"machine_id": "chukes04", "slot_number": slot, "product_id": pid, "product_name": name,
            "sku_id": sku, "remain": remain, "max_capacity": cap}


prev = {("chukes04", "009"): rec("009", 118, "One Piece OP - 18 Box", "OP 18", 4),
        ("chukes04", "035"): rec("035", 218, "One Piece OP - 18", "OP 18", 12, cap=12),
        ("chukes04", "040"): rec("040", 218, "One Piece OP - 18", "OP 18", 6, cap=12)}
cur = [rec("009", 118, "One Piece OP - 18 Box", "OP 18", 1),             # ขายออก 3 กล่อง
       rec("035", 218, "One Piece OP - 18", "OP 18", 10, cap=12),        # ขายออก 2 ซอง
       rec("040", 218, "One Piece OP - 18", "OP 18", 12, cap=12)]        # ขาย 3 + เติม 9
sold = {("chukes04", "009"): 72, ("chukes04", "035"): 2, ("chukes04", "040"): 3}
ev = _build_vms_events(cur, prev, sold, {"chukes04"}, PREV_T, BASE, PPB)
check("ช่องกล่องขายออกเฉย ๆ → ไม่มี event ปลอม", [e["slot_number"] for e in ev if e["slot_number"] == "009"], [])
check("ช่องซองขายออก → ไม่มี event", [e for e in ev if e["slot_number"] == "035"], [])
e040 = [e for e in ev if e["slot_number"] == "040"]
check("ช่องซองเติมจริง ยังจับได้ (12−6)+3 = 9", [(e["change_type"], e["qty_added"], e["sold_between"]) for e in e040],
      [("refill", 9, 3)])

cur2 = [rec("009", 118, "One Piece OP - 18 Box", "OP 18", 4)]
prev2 = {("chukes04", "009"): rec("009", 118, "One Piece OP - 18 Box", "OP 18", 1)}
ev2 = _build_vms_events(cur2, prev2, {("chukes04", "009"): 24}, {"chukes04"}, PREV_T, BASE, PPB)
check("ช่องกล่อง ขาย 1 แล้วเติมเต็ม → เติม 4 กล่อง · ขาย 1 กล่อง (หน่วยกล่องทั้งคู่)",
      [(e["change_type"], e["qty_added"], e["sold_between"], e["is_box"]) for e in ev2], [("refill", 4, 1, True)])

# สลับสินค้าในช่องกล่อง — sold_between ของของเก่าต้องเป็นกล่องด้วย
cur3 = [rec("009", 119, "One Piece OP - 19 Box", "OP 19", 4)]
prev3 = {("chukes04", "009"): rec("009", 118, "One Piece OP - 18 Box", "OP 18", 2)}
ev3 = _build_vms_events(cur3, prev3, {("chukes04", "009"): 48}, {"chukes04"}, PREV_T, BASE, PPB)
out = [e for e in ev3 if e["change_type"] == "swap_out"]
check("สลับของ: swap_out ของเก่าลงยอดขายเป็นกล่อง (48 ซอง → 2)", [e["sold_between"] for e in out], [2])
check("สลับของ: swap_in ของใหม่ 4 กล่อง", [(e["change_type"], e["qty_added"]) for e in ev3 if e["change_type"] == "swap_in"],
      [("swap_in", 4)])

ev4 = _build_vms_events(cur, prev, sold, {"chukes04"}, PREV_T, BASE)          # ไม่ส่ง ppb_map
check("ไม่มีตารางซองต่อกล่อง → พฤติกรรมเดิม (ยังไม่ระเบิด)", len(ev4) >= 1, True)

print("\n── ตัวซ่อม compute_sold ──")
events = [{"id": 1, "grain": "slot", "machine_id": "chukes04", "slot_number": "009", "sku_id": "OP 18", "is_box": True,
           "prev_synced_at": "2026-12-05T03:00:00", "synced_at": "2026-12-05T09:54:00", "sold_between": 72},
          {"id": 2, "grain": "slot", "machine_id": "chukes04", "slot_number": "035", "sku_id": "OP 18", "is_box": False,
           "prev_synced_at": "2026-12-05T03:00:00", "synced_at": "2026-12-05T09:54:00", "sold_between": 0}]
sales = [{"machine_id": "chukes04", "slot_number": "009", "sku_id": "OP 18", "quantity_sold": 24, "sold_at": "2026-12-05T03:27:00"},
         {"machine_id": "chukes04", "slot_number": "009", "sku_id": "OP 18", "quantity_sold": 24, "sold_at": "2026-12-05T04:32:00"},
         {"machine_id": "chukes04", "slot_number": "009", "sku_id": "OP 18", "quantity_sold": 24, "sold_at": "2026-12-05T07:47:00"},
         {"machine_id": "chukes04", "slot_number": "009", "sku_id": "OP 18", "quantity_sold": 24, "sold_at": "2026-12-05T10:33:00"},  # นอกช่วง
         {"machine_id": "chukes04", "slot_number": "035", "sku_id": "OP 18", "quantity_sold": 2, "sold_at": "2026-12-05T05:00:00"}]
want = rc.compute_sold(events, sales, PPB)
check("ช่องกล่อง 3 แถวขายในช่วง (72 ซอง) → 3 กล่อง", want[1], 3)
check("ช่องซอง → 2 ซอง", want[2], 2)
check("ไม่ส่ง ppb_map → คงหน่วยซอง (พฤติกรรมเดิม)", rc.compute_sold(events, sales)[1], 72)

print()
if fails:
    print(f"❌ ไม่ผ่าน {len(fails)} ข้อ: {' · '.join(fails)}")
    sys.exit(1)
print("✅ ผ่านครบทุกข้อ")
