"""แจ้งเตือน "ช่องที่ยังเป็น 0 หลังรอบเติม" — จับเคสแอดมินใส่ของแล้วลืมกดเติมในหลังบ้าน

ทำไมต้องมี (เคสจริง 6–13 ธ.ค. 2026 · ตู้ชลบุรี chukes04 ช่อง 009):
    แอดมินไปเติม 6 ธ.ค. กดเติม 23 ช่อง แต่ช่อง 009 (OP-18 Box · ใส่ไป 4 กล่อง) ไม่ได้กด
    VMS จึงถือว่าช่องนี้หมด ตู้ไม่ขาย ทั้งที่มีของ — ค้าง 7 วันจนแอดมินมากดจากหลังบ้าน
    ข้อมูลที่ใช้จับมีครบตั้งแต่เช้าวันที่ 6 (ช่องอื่นถูกเติม + ช่องนี้ 0 ค้างจากรอบก่อน)
    แต่ไม่มีใครได้รับแจ้ง — ตัวนี้ปิดช่องโหว่นั้น

กติกา (ต่อตู้ ต่อรอบซิงค์):
    รอบเติม  = มีช่องที่ตัวเลขขึ้น หรือเปลี่ยนสินค้าแล้วมีของ ≥ MIN_REFILLED ช่อง
               (รอบปกติที่มีแต่ขายออก ไม่นับ — จะได้ไม่เตือนทุกเที่ยงคืน)
    ช่องค้าง = ตั้งสินค้าไว้ แต่ตอนนี้เป็น 0 · แยกป้าย 2 แบบ
               "ค้างจากก่อนรอบ"  รอบก่อนก็ 0 อยู่แล้ว  ← เคสชลบุรี ชัดสุด
               "หมดระหว่างรอบ"   รอบก่อนยังมี แต่มาถึงรอบนี้เป็น 0 — อาจขายหมดหลังแอดมินกลับ
                                   หรือแอดมินเติมแล้วลืมกดก็ได้ จึงบอกไว้ให้เช็ก
    รอบเติมที่มีช่องค้าง → 1 ข้อความต่อตู้ เข้ากลุ่มแอดมิน

⚠️ ต้องเรียก **ก่อน** save_to_supabase (ต้องเทียบกับ machine_stock รอบก่อน)
   และ **หลัง** slot_empty.apply (ให้ records มี empty_since ไว้บอกว่าว่างมาตั้งแต่เมื่อไหร่)

⚠️ เฉพาะตู้ VMS (chukes01–04) ตามโจทย์ — ตู้ WW/Payif ยังไม่ทำ (เจ้าของสั่งไม่ขยายข้ามยี่ห้อ
   ถ้าไม่ได้ขอ) และ WW อ่านสต็อกเป็น SKU รวมหลายช่อง กติกา "ช่องค้าง" ต้องคิดใหม่อยู่ดี
"""

MIN_REFILLED = 3      # ต่ำกว่านี้ไม่ถือเป็นรอบเติม (กดจากหลังบ้านช่องสองช่อง ไม่ใช่การไปหน้าตู้)


def _identity(rec):
    """ตัวตนสินค้าในช่อง — VMS ใช้ product_id (ตรงกับ slot_tracking._identity)"""
    return rec.get("product_id") if rec.get("product_id") is not None else rec.get("product_name")


def find_forgotten(records, prev_rows, min_refilled=MIN_REFILLED):
    """คืน dict machine_id → {"refilled": n, "stuck": [...]} เฉพาะตู้ที่เป็นรอบเติมและมีช่องค้าง 0

    records:   ที่ scrape มาใหม่ (ก่อน save) — ใช้ machine_id, slot_number, product_id,
               product_name, sku_id, remain, max_capacity, empty_since (ถ้ามี)
    prev_rows: machine_stock รอบก่อน — ใช้ machine_id, slot_number, product_id, remain

    stuck แต่ละตัว: slot_number, product_name, sku_id, max_capacity, empty_since,
                    since_prev (True = รอบก่อนก็ 0 แล้ว · False = หมดระหว่างรอบ)
    """
    prev = {}
    for r in prev_rows or []:
        prev[(r.get("machine_id"), str(r.get("slot_number") or ""))] = r

    refilled: dict[str, int] = {}
    stuck: dict[str, list] = {}
    for rec in records or []:
        mid = rec.get("machine_id")
        old = prev.get((mid, str(rec.get("slot_number") or "")))
        if old is None:
            continue                       # ช่องใหม่ ไม่มีฐานเทียบ
        now_q = rec.get("remain") or 0
        old_q = old.get("remain") or 0
        changed = _identity(rec) != _identity(old)

        if now_q > old_q or (changed and now_q > 0):
            refilled[mid] = refilled.get(mid, 0) + 1
            continue

        # ช่องว่างที่ไม่มีสินค้าตั้งไว้ (เลิกใช้ช่อง) ไม่ใช่ "ลืมกด" — ข้าม
        if now_q == 0 and (rec.get("product_name") or rec.get("sku_id")):
            stuck.setdefault(mid, []).append({
                "slot_number": rec.get("slot_number"),
                "product_name": rec.get("product_name"),
                "sku_id": rec.get("sku_id"),
                "max_capacity": rec.get("max_capacity"),
                "empty_since": rec.get("empty_since"),
                "since_prev": old_q == 0,
            })

    out = {}
    for mid, slots in stuck.items():
        n = refilled.get(mid, 0)
        if n >= min_refilled:
            # ค้างจากก่อนรอบขึ้นก่อน (น่าสงสัยกว่า) แล้วเรียงเลขช่อง
            slots.sort(key=lambda s: (not s["since_prev"], str(s["slot_number"] or "")))
            out[mid] = {"refilled": n, "stuck": slots}
    return out


def load_prev(supabase, machine_ids):
    """อ่านสภาพช่องรอบก่อน (ก่อนถูก save ทับ)"""
    res = (supabase.table("machine_stock")
           .select("machine_id, slot_number, product_id, product_name, remain")
           .in_("machine_id", list(machine_ids)).execute())
    return res.data or []


def apply(supabase, records, synced_at, log=print):
    """ทางลัดสำหรับ scraper — เทียบรอบก่อน แล้วส่ง Telegram ตู้ที่เข้าเงื่อนไข · คืน dict ที่พบ"""
    if not records:
        return {}
    machine_ids = {r.get("machine_id") for r in records if r.get("machine_id")}
    prev = load_prev(supabase, machine_ids)
    if not prev:
        return {}                          # รอบแรกของตู้ (seed) ไม่มีฐานเทียบ
    found = find_forgotten(records, prev)
    if not found:
        return {}

    names = {}
    try:
        res = supabase.table("machines").select("machine_id,name").in_("machine_id", list(found)).execute()
        names = {r["machine_id"]: r.get("name") for r in (res.data or [])}
    except Exception:
        pass

    from telegram_alert import alert_forgotten_refill
    for mid, info in found.items():
        n_prev = sum(1 for s in info["stuck"] if s["since_prev"])
        log(f"🔔 {mid}: รอบเติม {info['refilled']} ช่อง แต่ยังเป็น 0 อยู่ {len(info['stuck'])} ช่อง "
            f"(ค้างจากก่อนรอบ {n_prev}) → แจ้งกลุ่มแอดมิน")
        alert_forgotten_refill(mid, names.get(mid), info["refilled"], info["stuck"], synced_at)
    return found
