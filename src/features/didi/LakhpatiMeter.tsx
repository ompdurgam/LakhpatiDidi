import { Card } from "@/components/ui/Card"
import { ProgressBar } from "@/components/ui/ProgressBar"
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge"
import { useTr } from "@/i18n/tr"
import { lakhpatiMeterMetrics } from "@/lib/lakhpatiMeter"

import type { DidiProfileData } from "./useDidi"

const tone: Record<DidiProfileData["meter"]["status"], StatusTone> = {
  lakhpati: "green",
  threshold: "amber",
  in_progress: "blue",
  single_source: "amber",
  gap: "red",
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`

/** Annual income against the ₹1 lakh Lakhpati target; reddish below ₹1L, green at/above ₹1L. */
export function LakhpatiMeter({ meter }: { meter: DidiProfileData["meter"] }) {
  const tr = useTr()
  const metrics = lakhpatiMeterMetrics(meter.income, meter.target)
  const done = metrics.reached
  return (
    <Card
      className={`didi-meter${done ? " lakhpati" : ""}`}
      title={tr("लखपति मीटर")}
      subtitle={tr("वार्षिक शुद्ध आय")}
      action={<StatusBadge label={meter.statusLabel} tone={tone[meter.status]} />}
    >
      <div className="didi-meter-figure">
        <strong>{rupees(meter.income)}</strong>
        <span>{metrics.extra > 0 ? `+${rupees(metrics.extra)}` : `/ ${rupees(meter.target)}`}</span>
      </div>
      <div className="didi-meter-bar">
        <ProgressBar value={metrics.fillPct} label={tr("लखपति मीटर")} />
        <i
          className="didi-meter-mark"
          style={{ left: `${metrics.markPct}%` }}
          title={tr("थ्रेशोल्ड {{amount}}", { amount: rupees(meter.target) })}
        />
      </div>
      <p className="didi-meter-note">
        {done
          ? tr("बधाई हो! आप लखपति दीदी बन चुकी हैं।")
          : tr("लखपति बनने के लिए ₹{{amount}} और चाहिए ({{n}}% पूरा)।", {
              amount: meter.remaining.toLocaleString("en-IN"),
              n: meter.percent,
            })}
      </p>
      {meter.activeSources < 2 && !done && (
        <p className="didi-meter-tip">
          {tr("सुझाव: आय का एक और स्रोत जोड़ने से लखपति बनना आसान होगा।")}
        </p>
      )}
    </Card>
  )
}
