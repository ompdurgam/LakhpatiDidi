import { useState } from "react"

import type { IncomeEntry } from "@/features/survey/types"
import { useTr } from "@/i18n/tr"
import { lakhpatiMeterMetrics } from "@/lib/lakhpatiMeter"

const QUARTERS = [
  { code: "Q1", label: "Q1 (Jan–Mar)" },
  { code: "Q2", label: "Q2 (Apr–Jun)" },
  { code: "Q3", label: "Q3 (Jul–Sep)" },
  { code: "Q4", label: "Q4 (Oct–Dec)" },
] as const

const QUARTER_ORDER: string[] = QUARTERS.map((q) => q.code)

const MONTH_TO_QUARTER: Record<string, string> = {
  Jan: "Q1",
  Feb: "Q1",
  Mar: "Q1",
  Apr: "Q2",
  May: "Q2",
  Jun: "Q2",
  Jul: "Q3",
  Aug: "Q3",
  Sep: "Q3",
  Oct: "Q4",
  Nov: "Q4",
  Dec: "Q4",
}

function normalizeQuarters(items: string[]) {
  const mapped = new Set(
    items
      .map((item) => MONTH_TO_QUARTER[item] ?? item)
      .filter((item) => QUARTER_ORDER.includes(item)),
  )
  return QUARTER_ORDER.filter((code) => mapped.has(code))
}

export function IncomeBaselineForm({
  entries,
  setEntries,
}: {
  entries: IncomeEntry[]
  setEntries: (entries: IncomeEntry[]) => void
}) {
  const tr = useTr()
  const [expanded, setExpanded] = useState(0)
  const updateEntry = (index: number, patch: Partial<IncomeEntry>) =>
    setEntries(
      entries.map((entry, entryIndex) => (entryIndex === index ? { ...entry, ...patch } : entry)),
    )
  const toggleQuarter = (index: number, quarter: string) => {
    const current = normalizeQuarters(entries[index].months)
    const next = current.includes(quarter)
      ? current.filter((item) => item !== quarter)
      : [...current, quarter]
    updateEntry(index, {
      months: QUARTER_ORDER.filter((code) => next.includes(code)),
    })
  }
  const gross = entries.reduce((sum, entry) => sum + entry.gross, 0)
  const cost = entries.reduce((sum, entry) => sum + entry.cost, 0)
  const net = gross - cost
  const activeSources = entries.filter((entry) => entry.gross > 0).length
  const incomeQuarters = new Set(
    entries.flatMap((entry) => (entry.gross >= 5000 ? normalizeQuarters(entry.months) : [])),
  ).size
  const meter = lakhpatiMeterMetrics(net)
  return (
    <div className="section-form income-section">
      <p className="section-help">
        {tr("प्रत्येक आय स्रोत खोलकर तिमाही और वार्षिक राशि भरें। शुद्ध आय स्वतः निकलेगी।")}
      </p>
      <div className="expandable-list">
        {entries.map((entry, index) => {
          const selectedQuarters = normalizeQuarters(entry.months)
          return (
            <div className={`expandable-card ${expanded === index ? "open" : ""}`} key={entry.name}>
              <button
                className="expandable-head"
                onClick={() => setExpanded(expanded === index ? -1 : index)}
              >
                <span className={`source-dot ${entry.gross > 0 ? "active" : ""}`} />
                <strong>{tr(entry.name)}</strong>
                <span>
                  {entry.gross > 0
                    ? tr("शुद्ध ₹{{amount}}", {
                        amount: (entry.gross - entry.cost).toLocaleString("en-IN"),
                      })
                    : tr("आय नहीं")}
                </span>
                <b>{expanded === index ? "−" : "+"}</b>
              </button>
              {expanded === index && (
                <div className="expandable-body">
                  <span className="field-caption">{tr("आय वाली तिमाही")}</span>
                  <div className="month-chips">
                    {QUARTERS.map((quarter) => (
                      <button
                        key={quarter.code}
                        className={selectedQuarters.includes(quarter.code) ? "selected" : ""}
                        onClick={() => toggleQuarter(index, quarter.code)}
                      >
                        {quarter.label}
                      </button>
                    ))}
                  </div>
                  <div className="money-grid">
                    <label>
                      <span>{tr("सकल आय ₹")}</span>
                      <input
                        type="number"
                        value={entry.gross}
                        onChange={(event) =>
                          updateEntry(index, {
                            gross: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>{tr("लागत ₹")}</span>
                      <input
                        type="number"
                        value={entry.cost}
                        onChange={(event) =>
                          updateEntry(index, { cost: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label className="auto-money">
                      <span>{tr("शुद्ध आय ₹")}</span>
                      <input readOnly value={(entry.gross - entry.cost).toLocaleString("en-IN")} />
                    </label>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="income-totals">
        <div>
          <span>{tr("कुल सकल")}</span>
          <strong>₹{gross.toLocaleString("en-IN")}</strong>
        </div>
        <div>
          <span>{tr("कुल लागत")}</span>
          <strong>₹{cost.toLocaleString("en-IN")}</strong>
        </div>
        <div className="net-total">
          <span>{tr("कुल वार्षिक शुद्ध आय")}</span>
          <strong>₹{net.toLocaleString("en-IN")}</strong>
        </div>
        <div>
          <span>{tr("₹5000+ आय वाली तिमाही")}</span>
          <strong>{incomeQuarters}/4</strong>
        </div>
      </div>
      <div className={`income-meter detailed${meter.reached ? " lakhpati" : ""}`}>
        <div>
          <span>{tr("लखपति मीटर")}</span>
          <strong>
            ₹{net.toLocaleString("en-IN")}
            {meter.extra > 0 ? ` (+₹${meter.extra.toLocaleString("en-IN")})` : " / ₹1,00,000"}
          </strong>
        </div>
        <div className={`meter-scale${meter.reached ? " lakhpati" : ""}`}>
          <i style={{ width: `${meter.fillPct}%` }} />
          <b className="lakhpati-mark" style={{ left: `${meter.markPct}%` }}>
            <small>₹1L</small>
          </b>
        </div>
        <div className="meter-labels">
          <span>₹0</span>
          <span>
            {meter.extra > 0
              ? tr("₹1L से +₹{{amount}} अधिक", { amount: meter.extra.toLocaleString("en-IN") })
              : tr("लखपति")}
          </span>
        </div>
        <div className="source-count">
          <strong>
            {tr("सक्रिय आय स्रोत:")} {activeSources}
          </strong>
          {activeSources < 2 && (
            <span className="status amber">{tr("एकल आय स्रोत – दूसरा स्रोत जोड़ें")}</span>
          )}
        </div>
      </div>
    </div>
  )
}
