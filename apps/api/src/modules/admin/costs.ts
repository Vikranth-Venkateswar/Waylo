/**
 * Media hosting cost model for the admin Costs page and budget alerts.
 * Pure TypeScript (no I/O) so it is unit-tested.
 *
 * Exact figures come from Bunny's own bill when a read-only billing key is
 * set. Everything else is an ESTIMATE from list prices and our own records of
 * stored bytes; the page labels which is which.
 */

/** List prices in US dollars, checked December 2026. Update when providers change them. */
export const COST_RATES = {
  /** Cloudflare R2 Standard storage per GB-month, after the free allowance. */
  r2StoragePerGbMonth: 0.015,
  r2FreeGb: 10,
  /** Bunny Stream storage per GB-month (main region, no replication). */
  bunnyStoragePerGbMonth: 0.02,
  /** Bunny's minimum monthly charge once the trial ends. */
  bunnyMinimumMonthly: 1,
} as const;

export const ALERT_THRESHOLDS = [50, 75, 90, 100] as const;

export interface CostInputs {
  now: Date;
  budgetUsd: number;
  /** Bytes we store on Cloudflare R2 (photos, avatars, videos not on Bunny). */
  r2Bytes: number;
  /** Bytes of videos hosted on Bunny, from our records. */
  bunnyBytes: number;
  bunnyEnabled: boolean;
  /** Bunny's actual charges so far this month, when the billing key is set. */
  bunnyChargesUsd?: number | null;
}

export interface CostLine {
  label: string;
  /** "actual" = from the provider's bill; "estimate" = from list prices and our records. */
  basis: 'actual' | 'estimate';
  monthToDateUsd: number;
  projectedUsd: number;
  detail: string;
}

export interface CostSummary {
  month: string;
  /** Share of the month elapsed, 0–1. */
  monthElapsed: number;
  budgetUsd: number;
  lines: CostLine[];
  monthToDateUsd: number;
  projectedUsd: number;
  /** Month-to-date spend as a percentage of the budget (0 when there is no budget). */
  usedPct: number;
  projectedPct: number;
  /** Alert thresholds the month-to-date spend has reached. */
  thresholdsReached: number[];
}

const GB = 1e9;
const round = (n: number) => Math.round(n * 10_000) / 10_000;

export function monthWindow(now: Date): { start: Date; end: Date; key: string; elapsed: number } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const elapsed = Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (end.getTime() - start.getTime())));
  return { start, end, key: start.toISOString().slice(0, 7), elapsed };
}

export function computeCosts(i: CostInputs): CostSummary {
  const w = monthWindow(i.now);
  // Never divide by (almost) zero in the first minutes of a month.
  const f = Math.max(w.elapsed, 1 / (31 * 24));
  const lines: CostLine[] = [];

  const r2Gb = i.r2Bytes / GB;
  const r2Monthly = Math.max(0, r2Gb - COST_RATES.r2FreeGb) * COST_RATES.r2StoragePerGbMonth;
  lines.push({
    label: 'Cloudflare R2 storage',
    basis: 'estimate',
    monthToDateUsd: round(r2Monthly * w.elapsed),
    projectedUsd: round(r2Monthly),
    detail: `${r2Gb.toFixed(2)} GB stored; first ${COST_RATES.r2FreeGb} GB free, then $${COST_RATES.r2StoragePerGbMonth}/GB-month. Downloads are free on R2.`,
  });

  if (i.bunnyEnabled) {
    if (i.bunnyChargesUsd != null) {
      lines.push({
        label: 'Bunny Stream',
        basis: 'actual',
        monthToDateUsd: round(i.bunnyChargesUsd),
        projectedUsd: round(Math.max(COST_RATES.bunnyMinimumMonthly, i.bunnyChargesUsd / f)),
        detail: `From Bunny's bill: storage, encoding and delivery so far this month. Projection assumes the same pace; Bunny's minimum is $${COST_RATES.bunnyMinimumMonthly}/month.`,
      });
    } else {
      const bunnyGb = i.bunnyBytes / GB;
      const storage = bunnyGb * COST_RATES.bunnyStoragePerGbMonth;
      lines.push({
        label: 'Bunny Stream',
        basis: 'estimate',
        monthToDateUsd: round(storage * w.elapsed),
        projectedUsd: round(Math.max(COST_RATES.bunnyMinimumMonthly, storage)),
        detail: `${bunnyGb.toFixed(2)} GB of video at $${COST_RATES.bunnyStoragePerGbMonth}/GB-month. Delivery is NOT included: add the read-only billing key to see Bunny's actual bill.`,
      });
    }
  }

  const monthToDateUsd = round(lines.reduce((a, l) => a + l.monthToDateUsd, 0));
  const projectedUsd = round(lines.reduce((a, l) => a + l.projectedUsd, 0));
  const usedPct = i.budgetUsd > 0 ? round((monthToDateUsd / i.budgetUsd) * 100) : 0;
  const projectedPct = i.budgetUsd > 0 ? round((projectedUsd / i.budgetUsd) * 100) : 0;
  return {
    month: w.key,
    monthElapsed: round(w.elapsed),
    budgetUsd: i.budgetUsd,
    lines,
    monthToDateUsd,
    projectedUsd,
    usedPct,
    projectedPct,
    thresholdsReached: i.budgetUsd > 0 ? ALERT_THRESHOLDS.filter((t) => usedPct >= t) : [],
  };
}
