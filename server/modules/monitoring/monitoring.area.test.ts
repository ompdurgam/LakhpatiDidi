import { beforeEach, describe, expect, it, vi } from "vitest"

const query = vi.fn()
vi.mock("../../db/pool.ts", () => ({
  one: vi.fn(),
  query: (...args: unknown[]) => query(...args),
}))

describe("villageStats stale-while-revalidate cache", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    query.mockReset()
  })

  it("coalesces concurrent initial loads and serves stale data while refreshing", async () => {
    let resolveLoad!: (rows: unknown[]) => void
    query.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve
        }),
    )

    const { invalidateVillageStats, villageStats } = await import("./monitoring.area.ts")
    const p1 = villageStats()
    const p2 = villageStats()
    expect(query).toHaveBeenCalledTimes(1)

    resolveLoad([
      {
        village_id: 1,
        gp_id: 2,
        block_id: 3,
        district_id: 4,
        households: 10,
        pld: 8,
        surveyed: 5,
        lakhpati: 2,
        threshold: 1,
        single_source: 1,
        b0: 1,
        b1: 1,
        b2: 1,
        b3: 2,
        income_sum: 400000,
      },
    ])
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1).toHaveLength(1)
    expect(r2[0].households).toBe(10)

    // Invalidating immediately does not drop cache or bypass the 30s refresh cooldown.
    invalidateVillageStats()
    const r3 = await villageStats()
    expect(r3[0].households).toBe(10)
    expect(query).toHaveBeenCalledTimes(1)

    // After cooldown, returns stale immediately and triggers one background refresh.
    vi.advanceTimersByTime(31_000)
    query.mockResolvedValueOnce([])
    const r4 = await villageStats()
    expect(r4[0].households).toBe(10)
    expect(query).toHaveBeenCalledTimes(2)
  })
})
