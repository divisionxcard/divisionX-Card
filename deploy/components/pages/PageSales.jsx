// PageSales — Dark Theme
import { useState } from "react"
import {
  CheckCircle, AlertTriangle, RefreshCw, X, Loader2, ShoppingCart,
  ChevronUp, ChevronDown, TrendingUp, Clock, Layers,
} from "lucide-react"
import {
  ResponsiveContainer, BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, Legend,
} from "recharts"
import { CHART_COLORS } from "../shared/constants"
import { fmt, fmtB, getLastNDays, fmtDayLabel, today, buildBrandMap, ksherFeePct, sheetSku } from "../shared/helpers"
import { buildCostIndex, costOn } from "../shared/costs"
import { KpiCard, SectionTitle } from "../shared/dx-components"
import { authFetch } from "../../lib/authFetch"

// ลำดับ SKU ตามที่เจ้าของใช้จริงเวลาจัดของ — เรียงตามค่าย แล้วตามเลขชุด
// ไม่ใช่เรียงตามตัวอักษร เพราะเวลาเทียบกับใบจัดของต้องไล่ตามลำดับนี้
//
// ⚠️ ค่าในลิสต์ต้องเป็น sku_id จริงเท่านั้น ห้ามใช้ชื่อที่แสดงบนหน้าจอ — สองอันนี้ต่างกัน:
//     'PKM M5 Abyss Eye' เดิมคือ id 'PKM Ghost' (เปลี่ยน id ตามชื่อจริง 30 ต.ค. 2026)
//     'YGH The Revals' แสดงว่า "Yu-Gi-Oh The Rivals"   (id ยังติดคำสะกดผิด)
//    ใส่ผิดจะไม่ error แต่ SKU นั้นจะตกไปท้ายตารางเงียบ ๆ
// SKU ที่ไม่อยู่ในลิสต์ (เช่น 'YGH The Heroes' หรือชุดใหม่ที่เพิ่งเพิ่ม) จะไปต่อท้าย
// เรียงตามยอดขาย — ไม่หายไปไหน
const SKU_ORDER = [
  "OP 01", "OP 02", "OP 03", "OP 04", "OP 05", "OP 06", "OP 07", "OP 08",
  "OP 09", "OP 10", "OP 11", "OP 12", "OP 13", "OP 14", "OP 15", "OP 16",
  "OP 17",
  "OP 18",
  "PRB 01", "PRB 02",
  "EB 01", "EB 02", "EB 03", "EB 04", "EB 05",
  // Dragon Ball
  "FB 01", "FB 02", "FB 03", "FB 04", "FB 05", "FB 06", "FB 07", "FB 08", "FB 09", "B29",
  // Naruto
  "NRT Jin - 1", "NRT Jin - 2", "NRT Series - 01", "NRT Series - 02",
  // Pokemon
  "PKM Dream EX", "PKM M5 Abyss Eye", "PKM Ninja", "PKM M7 Hadou Seeker",
  // Solo Leveling
  "SLL UA 51",
  // Yu-Gi-Oh
  "YGH Chaos Origins", "YGH The Revals", "YGH UT01",
  // Mobile Legends
  "MLBB HOD - 02",
  // Transformers
  "TF Overdrive 01",
  // My Little Pony
  "MLP SEA02", "MLP BP-01",
]
const SKU_RANK = new Map(SKU_ORDER.map((id, i) => [id, i]))
const skuRank = (id) => SKU_RANK.has(id) ? SKU_RANK.get(id) : Number.MAX_SAFE_INTEGER

// ─────────────────────────────────────────────
// SALES: SKU × Machine breakdown
// ─────────────────────────────────────────────
function SalesSkuByMachine({ sales, machines, skus }) {
  const [expandedMachine, setExpandedMachine] = useState(null)
  const [sortBy, setSortBy] = useState("rev")
  const [dateFilter, setDateFilter] = useState("all")
  const [fromDate, setFromDate] = useState(today())
  const [toDate, setToDate]     = useState(today())

  const filteredSales = dateFilter === "range"
    ? sales.filter(r => r.sold_at >= fromDate && r.sold_at <= toDate)
    : sales

  const machineSkuMap = {}
  machines.forEach(m => { machineSkuMap[m.machine_id] = {} })
  filteredSales.forEach(r => {
    if (!machineSkuMap[r.machine_id]) machineSkuMap[r.machine_id] = {}
    if (!machineSkuMap[r.machine_id][r.sku_id]) machineSkuMap[r.machine_id][r.sku_id] = { packQty: 0, boxQty: 0, rev: 0 }
    const raw = (r.product_name_raw || "").toLowerCase()
    const isBox = raw.includes("(box)") || raw.split(/\s+/).includes("box")
    if (isBox) machineSkuMap[r.machine_id][r.sku_id].boxQty += 1
    else machineSkuMap[r.machine_id][r.sku_id].packQty += r.quantity_sold || 0
    machineSkuMap[r.machine_id][r.sku_id].rev += r.revenue || 0
  })

  // รวมทุกตู้
  const grandTotal = filteredSales.reduce((a, r) => a + (r.revenue || 0), 0)
  let grandPack = 0, grandBox = 0
  filteredSales.forEach(r => {
    const raw = (r.product_name_raw || "").toLowerCase()
    const isBox = raw.includes("(box)") || raw.split(/\s+/).includes("box")
    if (isBox) grandBox += 1
    else grandPack += r.quantity_sold || 0
  })
  const grandTxn = new Set(filteredSales.map(r => r.transaction_id).filter(Boolean)).size

  return (
    <div className="dx-card" style={{ padding: 20 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--dx-text)" }}>
          รายการขายแยก SKU ต่อตู้
          {dateFilter === "range" && (
            <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 400, color: "var(--dx-text-muted)" }}>
              ({fmtDayLabel(fromDate)}{fromDate !== toDate ? ` → ${fmtDayLabel(toDate)}` : ""})
            </span>
          )}
        </h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <div style={{ display: "flex", gap: 4 }}>
            {[{ v: "all", l: "ทั้งหมด" }, { v: "range", l: "ช่วงวันที่" }].map(t => (
              <button key={t.v} onClick={() => setDateFilter(t.v)}
                className={`dx-chip ${dateFilter === t.v ? "dx-chip-active" : ""}`}
                style={{ padding: "5px 10px", fontSize: 11 }}>{t.l}</button>
            ))}
          </div>
          {dateFilter === "range" && (
            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}
                className="dx-input" style={{ width: "auto", padding: "6px 10px", fontSize: 11 }}/>
              <span style={{ fontSize: 11, color: "var(--dx-text-muted)" }}>→</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}
                className="dx-input" style={{ width: "auto", padding: "6px 10px", fontSize: 11 }}/>
            </div>
          )}
          <div style={{ display: "flex", gap: 4 }}>
            {[{ v: "sku", l: "SKU" }, { v: "rev", l: "ยอดขาย" }, { v: "qty", l: "จำนวน" }].map(t => (
              <button key={t.v} onClick={() => setSortBy(t.v)}
                className={`dx-chip ${sortBy === t.v ? "dx-chip-active" : ""}`}
                style={{ padding: "5px 10px", fontSize: 11 }}>{t.l}</button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {machines.map((m, mi) => {
          const skuData = machineSkuMap[m.machine_id] || {}
          const skuList = Object.entries(skuData)
            .map(([skuId, v]) => {
              const s = skus.find(sk => sk.sku_id === skuId)
              return { sku_id: skuId, name: s?.name || skuId, ...v }
            })
            .sort((a, b) => {
              if (sortBy === "sku") {
                const d = skuRank(a.sku_id) - skuRank(b.sku_id)
                // SKU ที่ไม่อยู่ในลิสต์ได้ rank เท่ากันหมด → ตัดสินด้วยยอดขายแทน
                // ไม่งั้นลำดับจะสลับไปมาทุกครั้งที่ re-render
                return d !== 0 ? d : b.rev - a.rev
              }
              return sortBy === "rev" ? b.rev - a.rev : b.qty - a.qty
            })
          // โหมด SKU เรียงตามลำดับการจัดของ ไม่ได้เรียงตามตัวเลข
          // → ทั้งแถบสัดส่วนและเหรียญ 🥇🥈🥉 ใช้ความหมายไม่ได้ ซ่อนทั้งคู่เฉพาะโหมดนี้
          const ranked = sortBy !== "sku"
          const machineTotal = skuList.reduce((a, r) => a + r.rev, 0)
          const machineTotalPack = skuList.reduce((a, r) => a + r.packQty, 0)
          const machineTotalBox = skuList.reduce((a, r) => a + r.boxQty, 0)
          const machineTxn = new Set(filteredSales.filter(r => r.machine_id === m.machine_id).map(r => r.transaction_id).filter(Boolean)).size
          const isExpanded = expandedMachine === m.machine_id

          return (
            <div key={m.machine_id} style={{
              borderRadius: 10, overflow: "hidden",
              border: "1px solid var(--dx-border)",
              background: "var(--dx-bg-input)",
            }}>
              <button onClick={() => setExpandedMachine(isExpanded ? null : m.machine_id)}
                style={{
                  width: "100%", padding: 14,
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  background: "transparent", border: "none", cursor: "pointer",
                  fontFamily: "inherit",
                  transition: "background .15s",
                }}
                onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.02)"}
                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{
                    width: 10, height: 10, borderRadius: 999,
                    background: CHART_COLORS[mi % CHART_COLORS.length],
                    boxShadow: `0 0 8px ${CHART_COLORS[mi % CHART_COLORS.length]}`,
                  }}/>
                  <div style={{ textAlign: "left" }}>
                    <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--dx-text)" }}>{m.name}</p>
                    <p style={{ margin: "2px 0 0", fontSize: 10, color: "var(--dx-text-muted)" }}>
                      {m.location} · {skuList.length} SKU
                    </p>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ textAlign: "right" }}>
                    <p className="dx-mono" style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "var(--dx-success)" }}>
                      {fmtB(machineTotal)}
                    </p>
                    <p style={{ margin: "2px 0 0", fontSize: 10, color: "var(--dx-text-muted)" }}>
                      {fmt(machineTxn)} ธุรกรรม
                      {machineTotalBox > 0 ? ` · ${fmt(machineTotalBox)} กล่อง` : ""}
                      {" · "}{fmt(machineTotalPack)} ซอง
                    </p>
                  </div>
                  {isExpanded
                    ? <ChevronUp size={14} style={{ color: "var(--dx-text-muted)" }}/>
                    : <ChevronDown size={14} style={{ color: "var(--dx-text-muted)" }}/>}
                </div>
              </button>

              {isExpanded && (
                <div style={{ borderTop: "1px solid var(--dx-border)" }}>
                  {skuList.length === 0 ? (
                    <p style={{ textAlign: "center", color: "var(--dx-text-muted)", padding: "24px 0", fontSize: 12 }}>
                      ไม่มีข้อมูลการขาย
                    </p>
                  ) : (
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: "var(--dx-bg-elevated)" }}>
                            <Th align="center" style={{ width: 44 }}>#</Th>
                            <Th align="left">SKU</Th>
                            <Th align="left" className="hidden sm:table-cell">ชื่อสินค้า</Th>
                            <Th align="right">ซอง</Th>
                            <Th align="right" style={{ color: "var(--dx-danger)" }}>กล่อง</Th>
                            <Th align="right">ยอดขาย</Th>
                            {ranked && <Th align="left" style={{ width: 100 }}>สัดส่วน</Th>}
                          </tr>
                        </thead>
                        <tbody>
                          {skuList.map((r, i) => {
                            // แถบวัดเทียบกับค่าสูงสุดในตู้นั้น — โหมดที่เรียงมากไปน้อย
                            // แถวแรกคือค่าสูงสุดอยู่แล้ว แต่หาเองไม่ต้องพึ่งลำดับ ปลอดภัยกว่า
                            const maxVal = ranked ? Math.max(...skuList.map(x => x[sortBy] || 0), 1) : 1
                            const pct = ranked ? ((r[sortBy] || 0) / maxVal) * 100 : 0
                            return (
                              <tr key={r.sku_id} style={{
                                borderBottom: "1px solid var(--dx-border)",
                                background: ranked && i < 3 ? "rgba(255,200,87,0.03)" : "transparent",
                              }}>
                                <td style={{ padding: "8px 12px", textAlign: "center", fontSize: 13 }}>
                                  {!ranked ? <span className="dx-mono" style={{ fontSize: 10, color: "var(--dx-text-muted)" }}>{i + 1}</span>
                                    : i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉"
                                    : <span className="dx-mono" style={{ fontSize: 10, color: "var(--dx-text-muted)" }}>{i + 1}</span>}
                                </td>
                                <td className="dx-mono" style={{ padding: "8px 8px", fontSize: 11, fontWeight: 600, color: "var(--dx-text)" }}>
                                  {sheetSku(r.sku_id)}
                                </td>
                                <td className="hidden sm:table-cell" style={{ padding: "8px 8px", fontSize: 11, color: "var(--dx-text-muted)", maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {r.name}
                                </td>
                                <td className="dx-mono" style={{ padding: "8px 8px", textAlign: "right", fontSize: 11, fontWeight: 500, color: r.packQty > 0 ? "var(--dx-cyan-soft)" : "var(--dx-text-muted)" }}>
                                  {r.packQty > 0 ? fmt(r.packQty) : "-"}
                                </td>
                                <td className="dx-mono" style={{ padding: "8px 8px", textAlign: "right", fontSize: 11, fontWeight: 500, color: r.boxQty > 0 ? "var(--dx-danger)" : "var(--dx-text-muted)" }}>
                                  {r.boxQty > 0 ? fmt(r.boxQty) : "-"}
                                </td>
                                <td className="dx-mono" style={{ padding: "8px 8px", textAlign: "right", fontSize: 11, fontWeight: 700, color: "var(--dx-success)" }}>
                                  {fmtB(r.rev)}
                                </td>
                                {ranked && (
                                  <td style={{ padding: "8px 12px" }}>
                                    <div style={{ height: 3, background: "var(--dx-bg-page)", borderRadius: 2, overflow: "hidden" }}>
                                      <div style={{
                                        height: "100%", width: `${pct}%`,
                                        background: "linear-gradient(90deg, var(--dx-cyan), var(--dx-cyan-bright))",
                                        boxShadow: "0 0 6px var(--dx-glow)",
                                      }}/>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            )
                          })}
                        </tbody>
                        <tfoot>
                          <tr style={{ background: "var(--dx-bg-elevated)", fontWeight: 600 }}>
                            {/* # · SKU · ชื่อสินค้า — ต้องเท่ากับจำนวนคอลัมน์ก่อนถึงช่อง "ซอง" */}
                            <td colSpan={3} style={{ padding: "8px 12px", fontSize: 10, color: "var(--dx-text-muted)", letterSpacing: 0.4 }}>
                              รวม {m.name}
                            </td>
                            <td className="dx-mono" style={{ padding: "8px 8px", textAlign: "right", fontSize: 10, color: "var(--dx-cyan-bright)" }}>
                              {fmt(machineTotalPack)} ซอง
                            </td>
                            <td className="dx-mono" style={{ padding: "8px 8px", textAlign: "right", fontSize: 10, color: "var(--dx-danger)" }}>
                              {fmt(machineTotalBox)} กล่อง
                            </td>
                            <td className="dx-mono" style={{ padding: "8px 8px", textAlign: "right", fontSize: 10, color: "var(--dx-success)" }}>
                              {fmtB(machineTotal)}
                            </td>
                            {ranked && <td/>}
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}

        {/* รวมทุกตู้ — มุมขวาล่าง */}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
          <div style={{
            display: "flex", alignItems: "center", gap: 14,
            padding: "10px 16px", borderRadius: 10,
            background: "var(--dx-bg-elevated)",
            border: "1px solid var(--dx-border-glow)",
            boxShadow: "0 0 14px -8px var(--dx-glow)",
          }}>
            <div style={{ textAlign: "right" }}>
              <p style={{ margin: 0, fontSize: 10, color: "var(--dx-text-muted)", letterSpacing: 0.5, textTransform: "uppercase" }}>
                รวมทุกตู้{dateFilter === "daily" ? ` · ${fmtDayLabel(selectedDate)}` : ""}
              </p>
              <p style={{ margin: "2px 0 0", fontSize: 10, color: "var(--dx-text-muted)" }}>
                {fmt(grandTxn)} ธุรกรรม
                {grandBox > 0 ? ` · ${fmt(grandBox)} กล่อง` : ""}
                {" · "}{fmt(grandPack)} ซอง
              </p>
            </div>
            <p className="dx-mono" style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "var(--dx-success)" }}>
              {fmtB(grandTotal)}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function PageSales({ machines, sales, skus, skuCosts = [], claims, onRefresh }) {
  const [viewMode, setViewMode] = useState("daily")
  const [machineSel, setMachineSel] = useState("all")
  const [syncingVms, setSyncingVms] = useState(false)
  const [syncingWw,  setSyncingWw]  = useState(false)
  const [syncingPayif, setSyncingPayif] = useState(false)
  const [syncMsg, setSyncMsg] = useState(null)

  const triggerSync = async (endpoint, label, setBusy) => {
    setBusy(true); setSyncMsg(null)
    try {
      const res = await authFetch(endpoint, { method: "POST" })
      const data = await res.json()
      if (data.success) {
        setSyncMsg({ type: "success", text: `สั่งดึง ${label} ย้อนหลัง 3 วันสำเร็จ — รอประมาณ 2-3 นาที แล้วกด refresh` })
      } else {
        setSyncMsg({ type: "error", text: data.error || "เกิดข้อผิดพลาด" })
      }
    } catch (err) { setSyncMsg({ type: "error", text: err.message }) }
    finally { setBusy(false) }
  }

  const filtered = machineSel === "all" ? sales : sales.filter(r => r.machine_id === machineSel)
  const brandMap = buildBrandMap(machines)
  const last7 = getLastNDays(7)
  const dailyData = last7.map(d => {
    const row = { day: fmtDayLabel(d) }
    machines.forEach(m => {
      const rows = sales.filter(r => r.sold_at === d && r.machine_id === m.machine_id)
      row[m.name] = rows.reduce((a, r) => a + r.revenue, 0)
    })
    return row
  })

  const totalRev = filtered.reduce((a, r) => a + r.revenue, 0)
  const totalKsherFee = filtered.reduce((a, r) => a + (r.revenue || 0) * ksherFeePct(brandMap[r.machine_id]), 0)
  const totalQty = filtered.reduce((a, r) => a + r.quantity_sold, 0)
  const totalTxn = new Set(filtered.map(r => r.transaction_id).filter(Boolean)).size
  const dayCount = Math.max(1, [...new Set(filtered.map(r => r.sold_at))].length)

  const skuMap = {}
  filtered.forEach(r => {
    if (!skuMap[r.sku_id]) skuMap[r.sku_id] = { qty: 0, rev: 0 }
    skuMap[r.sku_id].qty += r.quantity_sold
    skuMap[r.sku_id].rev += r.revenue
  })
  const topSkus = Object.entries(skuMap)
    .sort((a, b) => b[1].rev - a[1].rev).slice(0, 8)
    .map(([id, v]) => ({ sku_id: id, ...v }))

  // Filter claims ให้ตรงกับช่วง sales ที่แสดง + ตู้ที่เลือก
  // (ก่อนหน้าใช้ refund ทั้งหมดตั้งแต่เปิดร้าน → กำไรช่วงเวลาเพี้ยน)
  const salesDates = filtered.map(r => r.sold_at).filter(Boolean)
  const minDate = salesDates.length ? salesDates.reduce((a, b) => a < b ? a : b) : null
  const maxDate = salesDates.length ? salesDates.reduce((a, b) => a > b ? a : b) : null
  const totalRefund = (claims || [])
    .filter(c => {
      if (machineSel !== "all" && c.machine_id !== machineSel) return false
      if (!minDate || !maxDate) return false
      const d = (c.claimed_at || "").slice(0, 10)
      return d >= minDate && d <= maxDate
    })
    .reduce((a, c) => a + (parseFloat(c.refund_amount) || 0), 0)
  // Net profit = (revenue − Ksher fee) − COGS − refunds
  // COGS = ต้นทุนต่อซอง "ณ วันที่ขาย" ของแต่ละแถว (shared/costs.js) × จำนวนซอง — ช่วงที่คร่อมวันเปลี่ยนทุนได้ทุนถูกทั้งสองฝั่ง
  const costIndex = buildCostIndex(skuCosts, skus)
  const profit = filtered.reduce((a, r) => {
    const gross = r.revenue || 0
    const fee = gross * ksherFeePct(brandMap[r.machine_id])
    const cost = costOn(costIndex, r.sku_id, r.sold_at) * (r.quantity_sold || 0)
    return a + gross - fee - cost
  }, 0) - totalRefund

  const chartTooltipStyle = {
    background: "var(--dx-bg-elevated)",
    border: "1px solid var(--dx-border-glow)",
    borderRadius: 8,
    fontSize: 12,
    color: "var(--dx-text)",
  }

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
      {syncMsg && (
        <div style={{
          display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderRadius: 10, fontSize: 12,
          background: syncMsg.type === "success" ? "rgba(0,255,136,0.08)" : "rgba(255,68,102,0.08)",
          border: `1px solid ${syncMsg.type === "success" ? "rgba(0,255,136,0.25)" : "rgba(255,68,102,0.25)"}`,
          color: syncMsg.type === "success" ? "var(--dx-success)" : "var(--dx-danger)",
        }}>
          {syncMsg.type === "success" ? <CheckCircle size={16}/> : <AlertTriangle size={16}/>}
          <span style={{ flex: 1 }}>{syncMsg.text}</span>
          {syncMsg.type === "success" && (
            <button onClick={onRefresh}
              style={{
                padding: "4px 10px", borderRadius: 6, fontSize: 11, fontWeight: 600,
                background: "var(--dx-success)", color: "#0A1628", border: "none", cursor: "pointer",
                display: "inline-flex", alignItems: "center", gap: 4,
              }}>
              <RefreshCw size={12}/> Refresh
            </button>
          )}
          <button onClick={() => setSyncMsg(null)}
            style={{ background: "transparent", border: "none", cursor: "pointer", color: "var(--dx-text-muted)", display: "flex" }}>
            <X size={14}/>
          </button>
        </div>
      )}

      <SectionTitle
        pill="Sales · ตั้งแต่ 1 พ.ค."
        title="ยอดขาย"
        subtitle="ข้อมูลธุรกรรมและยอดขายจาก VMS"
        actions={
          <>
            <button onClick={() => triggerSync("/api/vms-sync", "VMS", setSyncingVms)} disabled={syncingVms} className="dx-btn dx-btn-primary"
              style={{ opacity: syncingVms ? 0.5 : 1, cursor: syncingVms ? "not-allowed" : "pointer" }}>
              {syncingVms ? <Loader2 size={13} className="animate-spin"/> : <RefreshCw size={13}/>}
              {syncingVms ? "กำลังสั่ง..." : "Sync VMS"}
            </button>
            <button onClick={() => triggerSync("/api/worldwide-sync", "WW", setSyncingWw)} disabled={syncingWw} className="dx-btn dx-btn-primary"
              style={{ opacity: syncingWw ? 0.5 : 1, cursor: syncingWw ? "not-allowed" : "pointer" }}>
              {syncingWw ? <Loader2 size={13} className="animate-spin"/> : <RefreshCw size={13}/>}
              {syncingWw ? "กำลังสั่ง..." : "Sync WW"}
            </button>
            <button onClick={() => triggerSync("/api/payif-sync", "Payif", setSyncingPayif)} disabled={syncingPayif} className="dx-btn dx-btn-primary"
              style={{ opacity: syncingPayif ? 0.5 : 1, cursor: syncingPayif ? "not-allowed" : "pointer" }}>
              {syncingPayif ? <Loader2 size={13} className="animate-spin"/> : <RefreshCw size={13}/>}
              {syncingPayif ? "กำลังสั่ง..." : "Sync Payif"}
            </button>
            <select value={machineSel} onChange={e => setMachineSel(e.target.value)}
              className="dx-input" style={{ width: "auto", padding: "9px 12px", fontSize: 12 }}>
              <option value="all">ทุกตู้</option>
              {machines.map(m => <option key={m.machine_id} value={m.machine_id}>{m.name}</option>)}
            </select>
            <div style={{ display: "flex", gap: 4 }}>
              {[{ v: "daily", l: "รายวัน" }, { v: "stacked", l: "สะสม" }].map(t => (
                <button key={t.v} onClick={() => setViewMode(t.v)}
                  className={`dx-chip ${viewMode === t.v ? "dx-chip-active" : ""}`}
                  style={{ padding: "6px 12px", fontSize: 11 }}>
                  {t.l}
                </button>
              ))}
            </div>
          </>
        }
      />

      {sales.length === 0 ? (
        <div className="dx-card" style={{ padding: 60, textAlign: "center" }}>
          <div style={{
            width: 64, height: 64, borderRadius: 16, margin: "0 auto 16px",
            display: "flex", alignItems: "center", justifyContent: "center",
            background: "rgba(0,212,255,0.05)",
            border: "1px dashed var(--dx-border-glow)",
            color: "var(--dx-cyan)",
          }}>
            <ShoppingCart size={28}/>
          </div>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--dx-text)" }}>ยังไม่มีข้อมูลยอดขาย</p>
          <p style={{ margin: "4px 0 0", fontSize: 11, color: "var(--dx-text-muted)" }}>
            ข้อมูลจะปรากฏหลัง VMS Scraper ทำงานครั้งแรก
          </p>
        </div>
      ) : (
        <>
          {/* KPIs */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
            <KpiCard icon={TrendingUp} label="ยอดขายรวม (gross)" value={fmtB(totalRev)} sub={`${fmt(totalTxn)} ธุรกรรม`} accent="success" glow/>
            <KpiCard icon={Layers} label="ซองที่ขาย" value={fmt(totalQty)} sub="ซอง" accent="purple"/>
            <KpiCard icon={TrendingUp} label="ค่าธรรมเนียม Ksher" value={`−${fmtB(totalKsherFee)}`} sub="VMS 1.5% · WW 0.5%" accent="danger"/>
            <KpiCard icon={Clock} label="เฉลี่ยต่อวัน" value={fmtB(Math.round(totalRev / dayCount))} accent="cyan"/>
            <KpiCard icon={TrendingUp} label="กำไรสุทธิ" value={fmtB(profit)} sub="หลัง Ksher + ต้นทุน + refund" accent="warning"/>
          </div>

          {/* รายการขายแยก SKU ต่อตู้ */}
          <SalesSkuByMachine sales={filtered} machines={machines} skus={skus}/>

          {/* Daily Chart */}
          <div className="dx-card" style={{ padding: 20 }}>
            <h2 style={{ margin: "0 0 14px", fontSize: 13, fontWeight: 600, color: "var(--dx-text)" }}>
              ยอดขาย 7 วันล่าสุด · แยกตู้ (บาท)
            </h2>
            <div className="dx-hud-grid" style={{ padding: "4px 0", borderRadius: 8 }}>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={dailyData} margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,212,255,0.08)"/>
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: "var(--dx-text-muted)" }} stroke="var(--dx-border)"/>
                  <YAxis tick={{ fontSize: 11, fill: "var(--dx-text-muted)" }} tickFormatter={v => fmt(v)} stroke="var(--dx-border)"/>
                  <Tooltip formatter={v => fmtB(v)} contentStyle={chartTooltipStyle} labelStyle={{ color: "var(--dx-text-muted)" }}
                    cursor={{ fill: "transparent" }}/>
                  <Legend wrapperStyle={{ fontSize: 11, color: "var(--dx-text-secondary)" }}/>
                  {machines.map((m, i) => (
                    <Bar key={m.machine_id} dataKey={m.name} fill={CHART_COLORS[i % CHART_COLORS.length]}
                      radius={viewMode === "stacked" ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                      stackId={viewMode === "stacked" ? "a" : undefined}/>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Top SKUs */}
          {topSkus.length > 0 && (
            <div className="dx-card" style={{ padding: 20 }}>
              <h2 style={{ margin: "0 0 14px", fontSize: 13, fontWeight: 600, color: "var(--dx-text)", display: "flex", alignItems: "center", gap: 6 }}>
                <TrendingUp size={14} style={{ color: "var(--dx-cyan)" }}/>
                Top SKU · ยอดขายสูงสุด
              </h2>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={topSkus} layout="vertical" margin={{ top: 0, right: 30, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,212,255,0.08)" horizontal={false}/>
                  <XAxis type="number" tick={{ fontSize: 11, fill: "var(--dx-text-muted)" }} tickFormatter={v => fmt(v)} stroke="var(--dx-border)"/>
                  <YAxis type="category" dataKey="sku_id" width={60} tick={{ fontSize: 11, fill: "var(--dx-text-secondary)" }} stroke="var(--dx-border)"/>
                  <Tooltip formatter={(v, n) => [n === "rev" ? fmtB(v) : fmt(v), n === "rev" ? "รายรับ" : "ซอง"]}
                    contentStyle={chartTooltipStyle} labelStyle={{ color: "var(--dx-text-muted)" }}/>
                  <Bar dataKey="rev" name="rev" fill="var(--dx-cyan)" radius={[0, 4, 4, 0]}
                    style={{ filter: "drop-shadow(0 0 4px var(--dx-glow))" }}/>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Th({ children, align = "left", style, className }) {
  return (
    <th className={className} style={{
      padding: "8px 8px",
      textAlign: align,
      fontSize: 10, fontWeight: 500,
      letterSpacing: 0.5, textTransform: "uppercase",
      color: "var(--dx-text-muted)",
      borderBottom: "1px solid var(--dx-border-strong)",
      ...style,
    }}>
      {children}
    </th>
  )
}
