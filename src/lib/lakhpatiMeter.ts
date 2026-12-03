export const LAKHPATI_TARGET = 100_000

const BASE_SCALE_RATIO = 1.25

/** Computes Lakhpati meter fill %, ₹1L mark %, reached state, and amount above target. */
export function lakhpatiMeterMetrics(income: number, target = LAKHPATI_TARGET) {
  const safeIncome = Math.max(0, income)
  const scaleMax = Math.max(target * BASE_SCALE_RATIO, safeIncome)
  return {
    reached: safeIncome >= target,
    extra: Math.max(0, safeIncome - target),
    fillPct: (safeIncome / scaleMax) * 100,
    markPct: (target / scaleMax) * 100,
  }
}
